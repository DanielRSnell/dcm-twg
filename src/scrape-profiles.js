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
    const buffer = fs.readFileSync(DB_PATH);
    const db = new SQL.Database(buffer);

    // Add enriched profile columns if they don't exist
    try {
        db.run(`ALTER TABLE properties ADD COLUMN scraped_profile INTEGER DEFAULT 0`);
    } catch (e) { /* column exists */ }

    try {
        db.run(`ALTER TABLE properties ADD COLUMN zip TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN city TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN state TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN country TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN website_url TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN services TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN description TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN certifications TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN gallery_images TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN site_code TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN operator_hq TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN latitude REAL`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN longitude REAL`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN nearest_datacenters TEXT`);
    } catch (e) { }
    try {
        db.run(`ALTER TABLE properties ADD COLUMN parent_facility TEXT`);
    } catch (e) { }

    return db;
}

function saveDB(db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
}

async function connectBrowser() {
    console.log('Connecting to browser on port 9225...');
    return await puppeteer.connect({
        browserURL: 'http://127.0.0.1:9225',
        defaultViewport: null
    });
}

function parseProfilePage($) {
    const profile = {};

    // Name
    profile.name = $('h1.customheader').text().trim();

    // Address block
    const addressBlock = $('.sub.header').first();
    const addressHtml = addressBlock.html() || '';
    const addressParts = addressHtml.split('<br>').map(p => cheerio.load(p).text().trim());

    profile.company = addressParts[0] || '';
    profile.street_address = addressParts[1] || '';

    // Parse zip and city from "75007 Carrollton"
    const zipCityMatch = (addressParts[2] || '').match(/^(\d+)\s*(.*)$/);
    if (zipCityMatch) {
        profile.zip = zipCityMatch[1];
        profile.city = zipCityMatch[2];
    } else {
        profile.zip = '';
        profile.city = addressParts[2] || '';
    }

    // State and country from "Texas, USA"
    const stateCountry = addressParts[3] || '';
    const scParts = stateCountry.split(',').map(s => s.trim());
    profile.state = scParts[0] || '';
    profile.country = scParts[1] || '';

    // Website URL
    const websiteLink = $('a[href^="/visit/datacenter/"]').attr('href');
    profile.website_url = websiteLink ? `${BASE_URL}${websiteLink}` : '';

    // Services (blue checkmark labels)
    const services = [];
    $('.profileoverview-module__eUeKtG__label').each((i, el) => {
        const text = $(el).text().trim();
        if (text) services.push(text);
    });
    profile.services = services;

    // Description
    profile.description = $('.ui.container > div').first().text().trim();

    // Certifications (Tier, PCI, etc.)
    const certs = [];
    $('button.profileoverview-module__eUeKtG__button').each((i, el) => {
        const text = $(el).text().trim();
        if (text) certs.push(text);
    });
    profile.certifications = certs;

    // Gallery images
    const images = [];
    $('img[srcset]').each((i, el) => {
        const srcset = $(el).attr('srcset') || '';
        // Extract original image URL from srcset
        const match = srcset.match(/url=([^&]+)/);
        if (match) {
            try {
                const imgUrl = decodeURIComponent(match[1]);
                if (imgUrl.includes('static.datacentermap.com')) {
                    images.push(imgUrl);
                }
            } catch (e) { }
        }
    });
    profile.gallery_images = [...new Set(images)]; // dedupe

    // Site code and operator HQ
    const operatorCard = $('.ui.centered.card .content').text();
    const siteCodeMatch = operatorCard.match(/Site Code:\s*(\w+)/);
    profile.site_code = siteCodeMatch ? siteCodeMatch[1] : '';

    const hqMatch = operatorCard.match(/Headquartered in\s*([^<]+)/);
    profile.operator_hq = hqMatch ? hqMatch[1].trim() : '';

    // Parent facility
    const parentMsg = $('.ui.icon.message .content');
    if (parentMsg.length) {
        const parentLink = parentMsg.find('a').attr('href');
        const parentName = parentMsg.find('.header').text().replace('Part of', '').trim();
        profile.parent_facility = parentName || '';
    } else {
        profile.parent_facility = '';
    }

    // Coordinates from mapbox URL
    const mapLink = $('a.mapbox-improve-map').attr('href') || '';
    const coordMatch = mapLink.match(/#\/([-\d.]+)\/([-\d.]+)/);
    if (coordMatch) {
        profile.longitude = parseFloat(coordMatch[1]);
        profile.latitude = parseFloat(coordMatch[2]);
    }

    // Nearest data centers
    const nearest = [];
    $('table.ui.striped.table tbody tr').each((i, row) => {
        const cells = $(row).find('td');
        if (cells.length >= 3) {
            nearest.push({
                distance: $(cells[0]).text().trim(),
                name: $(cells[1]).text().trim(),
                address: $(cells[2]).text().trim()
            });
        }
    });
    profile.nearest_datacenters = nearest;

    return profile;
}

async function checkRateLimited(page) {
    const url = page.url();
    return url.includes('/research/limited');
}

async function scrapeProfile(page, url) {
    console.log(`  Fetching: ${url}`);
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });

    if (await checkRateLimited(page)) {
        throw new Error('RATE_LIMITED');
    }

    // Wait for main content
    try {
        await page.waitForSelector('h1.customheader', { timeout: 15000 });
    } catch (e) {
        if (await checkRateLimited(page)) {
            throw new Error('RATE_LIMITED');
        }
        console.log('    Could not find profile header');
        return null;
    }

    const html = await page.content();
    const $ = cheerio.load(html);

    return parseProfilePage($);
}

async function scrapeTexasProfiles() {
    const db = await initDB();
    const browser = await connectBrowser();
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

    // Get Texas properties that haven't been scraped for profile yet
    const texasProps = db.exec(`
        SELECT p.id, p.name, p.href, c.name as city_name, s.name as state_name
        FROM properties p
        JOIN cities c ON p.city_id = c.id
        JOIN states s ON c.state_id = s.id
        WHERE s.name = 'Texas'
        AND (p.scraped_profile IS NULL OR p.scraped_profile = 0)
        ORDER BY c.name
    `);

    const rows = texasProps[0]?.values || [];
    console.log(`\nFound ${rows.length} Texas properties to scrape profiles for\n`);

    const updateStmt = `
        UPDATE properties SET
            scraped_profile = 1,
            zip = ?,
            city = ?,
            state = ?,
            country = ?,
            website_url = ?,
            services = ?,
            description = ?,
            certifications = ?,
            gallery_images = ?,
            site_code = ?,
            operator_hq = ?,
            latitude = ?,
            longitude = ?,
            nearest_datacenters = ?,
            parent_facility = ?
        WHERE id = ?
    `;

    let scraped = 0;
    for (let i = 0; i < rows.length; i++) {
        const [propId, propName, propHref, cityName, stateName] = rows[i];
        console.log(`[${i + 1}/${rows.length}] ${cityName} > ${propName}`);

        try {
            const profile = await scrapeProfile(page, propHref);

            if (profile) {
                db.run(updateStmt, [
                    profile.zip || '',
                    profile.city || cityName,
                    profile.state || stateName,
                    profile.country || 'USA',
                    profile.website_url || '',
                    JSON.stringify(profile.services || []),
                    profile.description || '',
                    JSON.stringify(profile.certifications || []),
                    JSON.stringify(profile.gallery_images || []),
                    profile.site_code || '',
                    profile.operator_hq || '',
                    profile.latitude || null,
                    profile.longitude || null,
                    JSON.stringify(profile.nearest_datacenters || []),
                    profile.parent_facility || '',
                    propId
                ]);
                saveDB(db);
                scraped++;
                console.log(`  ✓ Saved profile (${profile.services?.length || 0} services, ${profile.certifications?.length || 0} certs)`);
            } else {
                // Mark as scraped even if no data (to avoid retrying)
                db.run('UPDATE properties SET scraped_profile = 1 WHERE id = ?', [propId]);
                saveDB(db);
            }
        } catch (err) {
            if (err.message === 'RATE_LIMITED') {
                console.log('\n\n!!! RATE LIMITED !!!');
                console.log('Rotate your VPN/IP and run again to resume.');
                console.log(`Progress: ${scraped} profiles scraped this session.`);
                await browser.disconnect();
                process.exit(0);
            }
            console.log(`  Error: ${err.message}`);
        }

        // Delay between requests
        const delay = 3000 + Math.random() * 2000;
        await new Promise(r => setTimeout(r, delay));
    }

    console.log(`\n=== DONE ===`);
    console.log(`Scraped ${scraped} Texas property profiles`);

    await browser.disconnect();
}

scrapeTexasProfiles().catch(err => {
    console.error('Fatal error:', err.message);
    process.exit(1);
});
