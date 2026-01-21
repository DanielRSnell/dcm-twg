const puppeteer = require('puppeteer-core');
const cheerio = require('cheerio');
const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const BASE_URL = 'https://www.datacentermap.com';
const DB_PATH = path.join(__dirname, '..', 'data', 'datacenters.db');

let SQL;

async function initDB() {
    SQL = await initSqlJs();

    let db;
    if (fs.existsSync(DB_PATH)) {
        const buffer = fs.readFileSync(DB_PATH);
        db = new SQL.Database(buffer);
        console.log('Loaded existing database');
    } else {
        db = new SQL.Database();
        console.log('Created new database');
    }

    db.run(`
        CREATE TABLE IF NOT EXISTS states (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            href TEXT UNIQUE NOT NULL,
            datacenter_count INTEGER,
            scraped_cities INTEGER DEFAULT 0
        )
    `);

    db.run(`
        CREATE TABLE IF NOT EXISTS cities (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            state_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            href TEXT UNIQUE NOT NULL,
            datacenter_count INTEGER,
            scraped_properties INTEGER DEFAULT 0,
            FOREIGN KEY (state_id) REFERENCES states(id)
        )
    `);

    db.run(`
        CREATE TABLE IF NOT EXISTS properties (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            city_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            href TEXT UNIQUE NOT NULL,
            company TEXT,
            address TEXT,
            FOREIGN KEY (city_id) REFERENCES cities(id)
        )
    `);

    return db;
}

function saveDB(db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
}

async function connectBrowser() {
    console.log('Connecting to browser on port 9224...');
    return await puppeteer.connect({
        browserURL: 'http://127.0.0.1:9224',
        defaultViewport: null
    });
}

async function clearCookies(page) {
    const client = await page.target().createCDPSession();
    await client.send('Network.clearBrowserCookies');
    await client.detach();
}

async function getLinksFromTable(page, url) {
    console.log(`  Fetching: ${url}`);

    // Clear cookies before request
    await clearCookies(page);

    await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });

    // Check for rate limiting
    const currentUrl = page.url();
    if (currentUrl.includes('/research/limited')) {
        throw new Error('RATE_LIMITED');
    }

    await page.waitForSelector('table', { timeout: 30000 });

    const html = await page.content();
    const $ = cheerio.load(html);

    const links = [];
    $('table tbody tr').each((i, row) => {
        const link = $(row).find('td a');
        if (link.length) {
            const href = link.attr('href');
            const name = link.text().trim();
            const countCell = $(row).find('td.right.aligned');
            const count = parseInt(countCell.text().trim()) || 0;

            if (href && name) {
                links.push({
                    name,
                    href: href.startsWith('/') ? `${BASE_URL}${href}` : href,
                    dataCenterCount: count
                });
            }
        }
    });

    return links;
}

async function checkRateLimited(page) {
    const url = page.url();
    if (url.includes('/research/limited')) {
        return true;
    }
    const html = await page.content();
    return html.includes('research/limited') || html.includes('rate limit');
}

async function getPropertiesFromPage(page, url) {
    console.log(`  Fetching properties: ${url}`);

    // Clear cookies before request
    await clearCookies(page);

    await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });

    // Check for rate limiting
    if (await checkRateLimited(page)) {
        throw new Error('RATE_LIMITED');
    }

    try {
        await page.waitForSelector('a.ui.card', { timeout: 10000 });
    } catch (e) {
        // Check again after timeout - might have been redirected
        if (await checkRateLimited(page)) {
            throw new Error('RATE_LIMITED');
        }
        console.log('    No property cards found');
        return [];
    }

    const html = await page.content();
    const $ = cheerio.load(html);

    const properties = [];
    $('a.ui.card').each((i, card) => {
        const href = $(card).attr('href');
        const name = $(card).find('.header').text().trim();
        const descHtml = $(card).find('.description').html() || '';
        const descParts = descHtml.split('<br>').map(p => cheerio.load(p).text().trim());

        const company = descParts[0] || '';
        const address = descParts.slice(1).join(', ');

        if (href && name) {
            properties.push({
                name,
                href: href.startsWith('/') ? `${BASE_URL}${href}` : href,
                company,
                address
            });
        }
    });

    return properties;
}

async function scrapeUSA() {
    const db = await initDB();
    const browser = await connectBrowser();
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

    // Step 1: Get all states
    const existingStates = db.exec('SELECT COUNT(*) as count FROM states')[0]?.values[0][0] || 0;
    if (existingStates === 0) {
        console.log('\n=== STEP 1: Getting USA States ===');
        const states = await getLinksFromTable(page, `${BASE_URL}/usa/`);

        for (const state of states) {
            db.run('INSERT OR IGNORE INTO states (name, href, datacenter_count) VALUES (?, ?, ?)',
                [state.name, state.href, state.dataCenterCount]);
        }
        saveDB(db);
        console.log(`Saved ${states.length} states`);
    } else {
        console.log(`\nFound ${existingStates} states already in DB`);
    }

    // Step 2: Get cities for each state
    console.log('\n=== STEP 2: Getting Cities for Each State ===');
    const statesToScrape = db.exec('SELECT id, name, href FROM states WHERE scraped_cities = 0');
    const stateRows = statesToScrape[0]?.values || [];

    for (const [stateId, stateName, stateHref] of stateRows) {
        console.log(`\nProcessing state: ${stateName}`);
        try {
            const cities = await getLinksFromTable(page, stateHref);
            for (const city of cities) {
                db.run('INSERT OR IGNORE INTO cities (state_id, name, href, datacenter_count) VALUES (?, ?, ?, ?)',
                    [stateId, city.name, city.href, city.dataCenterCount]);
            }
            db.run('UPDATE states SET scraped_cities = 1 WHERE id = ?', [stateId]);
            saveDB(db);
            console.log(`  Saved ${cities.length} cities`);
        } catch (err) {
            console.log(`  Error: ${err.message}`);
        }

        await new Promise(r => setTimeout(r, 500));
    }

    // Step 3: Get properties for each city
    console.log('\n=== STEP 3: Getting Properties for Each City ===');
    const citiesToScrape = db.exec(`
        SELECT c.id, c.name, c.href, s.name as state_name
        FROM cities c
        JOIN states s ON c.state_id = s.id
        WHERE c.scraped_properties = 0
    `);
    const cityRows = citiesToScrape[0]?.values || [];

    let totalProperties = 0;
    for (let i = 0; i < cityRows.length; i++) {
        const [cityId, cityName, cityHref, stateName] = cityRows[i];
        console.log(`\n[${i+1}/${cityRows.length}] ${stateName} > ${cityName}`);

        try {
            const properties = await getPropertiesFromPage(page, cityHref);
            for (const prop of properties) {
                db.run('INSERT OR IGNORE INTO properties (city_id, name, href, company, address) VALUES (?, ?, ?, ?, ?)',
                    [cityId, prop.name, prop.href, prop.company, prop.address]);
            }
            db.run('UPDATE cities SET scraped_properties = 1 WHERE id = ?', [cityId]);
            saveDB(db);
            totalProperties += properties.length;
            console.log(`  Saved ${properties.length} properties (total: ${totalProperties})`);
        } catch (err) {
            if (err.message === 'RATE_LIMITED') {
                console.log('\n\n!!! RATE LIMITED !!!');
                console.log('Rotate your VPN and run the script again to resume.');
                console.log(`Progress saved. ${i}/${cityRows.length} cities done.`);
                await browser.disconnect();
                process.exit(0);
            }
            console.log(`  Error: ${err.message}`);
        }

        // Longer delay to avoid rate limiting (5-8 seconds random)
        const delay = 5000 + Math.random() * 3000;
        console.log(`  Waiting ${(delay/1000).toFixed(1)}s...`);
        await new Promise(r => setTimeout(r, delay));
    }

    // Print summary
    const statesCount = db.exec('SELECT COUNT(*) FROM states')[0]?.values[0][0] || 0;
    const citiesCount = db.exec('SELECT COUNT(*) FROM cities')[0]?.values[0][0] || 0;
    const propsCount = db.exec('SELECT COUNT(*) FROM properties')[0]?.values[0][0] || 0;

    console.log('\n=== SUMMARY ===');
    console.log(`States: ${statesCount}`);
    console.log(`Cities: ${citiesCount}`);
    console.log(`Properties: ${propsCount}`);
    console.log(`\nDatabase saved to: ${DB_PATH}`);

    await browser.disconnect();
}

scrapeUSA().catch(err => {
    console.error('Fatal error:', err.message);
    process.exit(1);
});
