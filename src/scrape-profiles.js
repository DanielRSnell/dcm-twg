const puppeteer = require('puppeteer-core');
const cheerio = require('cheerio');
const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const BASE_URL = 'https://www.datacentermap.com';
const DB_PATH = path.join(__dirname, '..', 'data', 'datacenters.db');

// Browser port - configurable via env or default to 9222
const BROWSER_PORT = process.env.BROWSER_PORT || 9222;

// ScraperAPI configuration
const SCRAPER_API_KEY = process.env.SCRAPER_API_KEY || '';
const SCRAPER_API_PROXY = `http://scraperapi:${SCRAPER_API_KEY}@proxy-server.scraperapi.com:8001`;

let SQL;

// All columns that need to exist in the properties table
const PROFILE_COLUMNS = [
    'scraped_profile INTEGER DEFAULT 0',
    'zip TEXT',
    'city TEXT',
    'state TEXT',
    'country TEXT',
    'website_url TEXT',
    'services TEXT',
    'description TEXT',
    'certifications TEXT',
    'gallery_images TEXT',
    'site_code TEXT',
    'operator_hq TEXT',
    'latitude REAL',
    'longitude REAL',
    'nearest_datacenters TEXT',
    'parent_facility TEXT',
    // Specs columns
    'power_capacity TEXT',
    'whitespace TEXT',
    'building_size TEXT',
    'ups_redundancy TEXT',
    'cooling_redundancy TEXT',
    'tier_design TEXT',
    'pci_certified INTEGER',
    'iso27001_certified INTEGER',
    'soc2_certified INTEGER',
    'soc3_certified INTEGER',
    'cctv INTEGER',
    'biometric_access INTEGER',
    'keycard_access INTEGER',
    'onsite_security TEXT',
    'onsite_technical TEXT',
    'year_operational TEXT',
    'tenancy_type TEXT',
    'roof_access INTEGER',
    'building_floors TEXT',
    'meet_me_room INTEGER',
    'ixp_count INTEGER',
    'peering_networks INTEGER',
    'network_providers INTEGER',
    'services_full_cabinets INTEGER',
    'services_partial_cabinets INTEGER',
    'services_shared_rackspace INTEGER',
    'services_cages INTEGER',
    'services_suites INTEGER',
    'services_build_to_suit INTEGER',
    'services_footprints INTEGER',
    'services_remote_hands INTEGER',
    // Ecosystem columns
    'ecosystem_providers TEXT'
];

async function initDB() {
    SQL = await initSqlJs();
    const buffer = fs.readFileSync(DB_PATH);
    const db = new SQL.Database(buffer);

    // Add all columns if they don't exist
    for (const colDef of PROFILE_COLUMNS) {
        const colName = colDef.split(' ')[0];
        try {
            db.run(`ALTER TABLE properties ADD COLUMN ${colDef}`);
            console.log(`  Added column: ${colName}`);
        } catch (e) { /* column exists */ }
    }

    return db;
}

function saveDB(db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
}

async function connectBrowser() {
    if (SCRAPER_API_KEY) {
        // Launch browser with ScraperAPI proxy
        console.log('Launching browser with ScraperAPI proxy...');

        // Find chromium
        const chromiumPaths = [
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable'
        ];
        let executablePath = null;
        for (const p of chromiumPaths) {
            if (fs.existsSync(p)) {
                executablePath = p;
                break;
            }
        }
        if (!executablePath) {
            throw new Error('Could not find Chromium/Chrome installation');
        }

        return await puppeteer.launch({
            executablePath,
            headless: true,
            ignoreHTTPSErrors: true,
            args: [
                `--proxy-server=proxy-server.scraperapi.com:8001`,
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--ignore-certificate-errors'
            ]
        });
    } else {
        // Connect to existing browser
        console.log(`Connecting to browser on port ${BROWSER_PORT}...`);
        return await puppeteer.connect({
            browserURL: `http://127.0.0.1:${BROWSER_PORT}`,
            defaultViewport: null
        });
    }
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

function parseSpecsPage($) {
    const specs = {};

    // Helper to check if a cell has a checkmark
    const hasCheck = (cell) => $(cell).find('i.checkmark.icon').length > 0;
    const hasClose = (cell) => $(cell).find('i.close.icon').length > 0;

    // Parse all tables on the specs page
    $('table.ui.striped.very.basic.table').each((i, table) => {
        $(table).find('tbody tr').each((j, row) => {
            const cells = $(row).find('td');
            if (cells.length >= 2) {
                const label = $(cells[0]).text().trim().toLowerCase();
                const valueCell = cells[1];
                const valueText = $(valueCell).text().trim();

                // Capacity section
                if (label.includes('built-out power') || label === 'fully built-out power') {
                    specs.power_capacity = valueText;
                } else if (label.includes('whitespace') || label === 'fully built-out whitespace') {
                    specs.whitespace = valueText;
                } else if (label.includes('building size') || label === 'total building size') {
                    specs.building_size = valueText;
                }
                // Power section
                else if (label.includes('ups redundancy')) {
                    specs.ups_redundancy = valueText;
                } else if (label.includes('cooling redundancy')) {
                    specs.cooling_redundancy = valueText;
                }
                // Compliance section
                else if (label.includes('tier design')) {
                    specs.tier_design = valueText;
                } else if (label.includes('dss pci') || label.includes('pci')) {
                    specs.pci_certified = hasCheck(valueCell) ? 1 : 0;
                } else if (label.includes('iso27001')) {
                    specs.iso27001_certified = hasCheck(valueCell) ? 1 : 0;
                } else if (label.includes('soc 2') || label.includes('soc2')) {
                    specs.soc2_certified = hasCheck(valueCell) ? 1 : 0;
                } else if (label.includes('soc 3') || label.includes('soc3')) {
                    specs.soc3_certified = hasCheck(valueCell) ? 1 : 0;
                }
                // Security section
                else if (label.includes('cctv')) {
                    specs.cctv = hasCheck(valueCell) ? 1 : 0;
                } else if (label.includes('biometric')) {
                    specs.biometric_access = hasCheck(valueCell) ? 1 : 0;
                } else if (label.includes('card access') || label.includes('keycard')) {
                    specs.keycard_access = hasCheck(valueCell) ? 1 : 0;
                } else if (label.includes('onsite security') || label.includes('security staff')) {
                    specs.onsite_security = valueText;
                } else if (label.includes('onsite technical') || label.includes('technical staff')) {
                    specs.onsite_technical = valueText;
                }
                // Building section
                else if (label.includes('year operational')) {
                    specs.year_operational = valueText;
                } else if (label.includes('tenancy type')) {
                    // Tenancy is in a different format
                    const tenancyText = $(cells[0]).text().trim();
                    const tenancyMatch = tenancyText.match(/Tenancy Type:\s*(.+)/i);
                    specs.tenancy_type = tenancyMatch ? tenancyMatch[1].trim() : valueText;
                } else if (label.includes('roof access')) {
                    specs.roof_access = hasCheck(valueCell) ? 1 : 0;
                } else if (label.includes('building floors') || label.includes('floors')) {
                    specs.building_floors = valueText;
                }
                // Amenities section
                else if (label.includes('meet-me-room') || label.includes('mmr')) {
                    specs.meet_me_room = hasCheck(valueCell) ? 1 : 0;
                }
                // Statistics section
                else if (label.includes('internet exchange')) {
                    specs.ixp_count = parseInt(valueText) || 0;
                } else if (label.includes('peering networks')) {
                    specs.peering_networks = parseInt(valueText) || 0;
                } else if (label.includes('network providers')) {
                    specs.network_providers = parseInt(valueText) || 0;
                }
                // Services section
                else if (label.includes('full cabinets')) {
                    specs.services_full_cabinets = hasCheck(valueCell) ? 1 : (hasClose(valueCell) ? 0 : null);
                } else if (label.includes('partial cabinets')) {
                    specs.services_partial_cabinets = hasCheck(valueCell) ? 1 : (hasClose(valueCell) ? 0 : null);
                } else if (label.includes('shared rackspace')) {
                    specs.services_shared_rackspace = hasCheck(valueCell) ? 1 : (hasClose(valueCell) ? 0 : null);
                } else if (label === 'cages') {
                    specs.services_cages = hasCheck(valueCell) ? 1 : (hasClose(valueCell) ? 0 : null);
                } else if (label === 'suites') {
                    specs.services_suites = hasCheck(valueCell) ? 1 : (hasClose(valueCell) ? 0 : null);
                } else if (label.includes('build-to-suit')) {
                    specs.services_build_to_suit = hasCheck(valueCell) ? 1 : (hasClose(valueCell) ? 0 : null);
                } else if (label === 'footprints') {
                    specs.services_footprints = hasCheck(valueCell) ? 1 : (hasClose(valueCell) ? 0 : null);
                } else if (label.includes('remote hands')) {
                    specs.services_remote_hands = hasCheck(valueCell) ? 1 : (hasClose(valueCell) ? 0 : null);
                }
            }
        });
    });

    // Handle tenancy type which might be in a different format (colspan)
    $('table.ui.striped.very.basic.table tbody tr').each((i, row) => {
        const cell = $(row).find('td[colspan]');
        if (cell.length) {
            const text = cell.text().trim();
            if (text.includes('Tenancy Type')) {
                const match = text.match(/Tenancy Type:\s*(.+)/i);
                if (match) {
                    specs.tenancy_type = match[1].replace(/[<>]/g, '').trim();
                }
            }
        }
    });

    return specs;
}

function parseEcosystemPage($) {
    const ecosystem = {
        providers: []
    };

    // Parse the service providers table
    $('table.ui.celled.table tbody tr').each((i, row) => {
        const cells = $(row).find('td');
        if (cells.length >= 4) {
            const provider = {
                name: $(cells[0]).find('a').text().trim() || $(cells[0]).text().trim(),
                link: $(cells[0]).find('a').attr('href') || '',
                colocation: [],
                cloud: [],
                connectivity: []
            };

            // Parse connectivity services (most common)
            $(cells[3]).find('.ui.basic.label').each((j, label) => {
                const serviceText = $(label).text().trim();
                if (serviceText) {
                    provider.connectivity.push(serviceText);
                }
            });

            // Parse colocation services
            $(cells[1]).find('.ui.basic.label').each((j, label) => {
                const serviceText = $(label).text().trim();
                if (serviceText) {
                    provider.colocation.push(serviceText);
                }
            });

            // Parse cloud services
            $(cells[2]).find('.ui.basic.label').each((j, label) => {
                const serviceText = $(label).text().trim();
                if (serviceText) {
                    provider.cloud.push(serviceText);
                }
            });

            if (provider.name) {
                ecosystem.providers.push(provider);
            }
        }
    });

    return ecosystem;
}

async function checkRateLimited(page) {
    const url = page.url();
    return url.includes('/research/limited');
}

async function fetchPage(page, url) {
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });

    if (await checkRateLimited(page)) {
        throw new Error('RATE_LIMITED');
    }

    // Wait for main content - use generic selector that works on all tabs
    // The header can be h1 or h2 depending on the page
    try {
        await page.waitForSelector('.customheader', { timeout: 15000 });
    } catch (e) {
        if (await checkRateLimited(page)) {
            throw new Error('RATE_LIMITED');
        }
        // Try a fallback selector
        try {
            await page.waitForSelector('.ui.container', { timeout: 5000 });
        } catch (e2) {
            return null;
        }
    }

    return await page.content();
}

async function scrapeFullProfile(page, baseUrl) {
    // Ensure baseUrl ends with /
    const url = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';

    console.log(`  Overview: ${url}`);
    const overviewHtml = await fetchPage(page, url);
    if (!overviewHtml) {
        console.log('    Could not load overview page');
        return null;
    }

    const profile = parseProfilePage(cheerio.load(overviewHtml));

    // Small delay between tab requests (reduced for ScraperAPI)
    await new Promise(r => setTimeout(r, 500));

    // Fetch specs page
    const specsUrl = url + 'specs/';
    console.log(`  Specs: ${specsUrl}`);
    const specsHtml = await fetchPage(page, specsUrl);
    if (specsHtml) {
        const specs = parseSpecsPage(cheerio.load(specsHtml));
        Object.assign(profile, specs);
    } else {
        console.log('    Could not load specs page');
    }

    // Small delay between tab requests (reduced for ScraperAPI)
    await new Promise(r => setTimeout(r, 500));

    // Fetch ecosystem page
    const ecosystemUrl = url + 'ecosystem/';
    console.log(`  Ecosystem: ${ecosystemUrl}`);
    const ecosystemHtml = await fetchPage(page, ecosystemUrl);
    if (ecosystemHtml) {
        const ecosystem = parseEcosystemPage(cheerio.load(ecosystemHtml));
        profile.ecosystem_providers = ecosystem.providers;
    } else {
        console.log('    Could not load ecosystem page');
    }

    return profile;
}

async function scrapeTexasProfiles(limit = null) {
    const db = await initDB();
    const browser = await connectBrowser();
    const page = await browser.newPage();

    // Authenticate with ScraperAPI proxy if configured
    if (SCRAPER_API_KEY) {
        await page.authenticate({
            username: 'scraperapi',
            password: SCRAPER_API_KEY
        });
        console.log('ScraperAPI proxy authentication configured');
    }

    // Use a Linux-friendly user agent
    await page.setUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

    // Get Texas properties that haven't been scraped for profile yet
    let query = `
        SELECT p.id, p.name, p.href, c.name as city_name, s.name as state_name
        FROM properties p
        JOIN cities c ON p.city_id = c.id
        JOIN states s ON c.state_id = s.id
        WHERE s.name = 'Texas'
        AND (p.scraped_profile IS NULL OR p.scraped_profile = 0)
        ORDER BY c.name
    `;
    if (limit) {
        query += ` LIMIT ${limit}`;
    }

    const texasProps = db.exec(query);
    const rows = texasProps[0]?.values || [];

    if (limit) {
        console.log(`\nTEST MODE: Scraping ${limit} property(s)\n`);
    }
    console.log(`Found ${rows.length} Texas properties to scrape profiles for\n`);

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
            parent_facility = ?,
            power_capacity = ?,
            whitespace = ?,
            building_size = ?,
            ups_redundancy = ?,
            cooling_redundancy = ?,
            tier_design = ?,
            pci_certified = ?,
            iso27001_certified = ?,
            soc2_certified = ?,
            soc3_certified = ?,
            cctv = ?,
            biometric_access = ?,
            keycard_access = ?,
            onsite_security = ?,
            onsite_technical = ?,
            year_operational = ?,
            tenancy_type = ?,
            roof_access = ?,
            building_floors = ?,
            meet_me_room = ?,
            ixp_count = ?,
            peering_networks = ?,
            network_providers = ?,
            services_full_cabinets = ?,
            services_partial_cabinets = ?,
            services_shared_rackspace = ?,
            services_cages = ?,
            services_suites = ?,
            services_build_to_suit = ?,
            services_footprints = ?,
            services_remote_hands = ?,
            ecosystem_providers = ?
        WHERE id = ?
    `;

    let scraped = 0;
    for (let i = 0; i < rows.length; i++) {
        const [propId, propName, propHref, cityName, stateName] = rows[i];
        console.log(`\n[${i + 1}/${rows.length}] ${cityName} > ${propName}`);

        try {
            const profile = await scrapeFullProfile(page, propHref);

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
                    // Specs data
                    profile.power_capacity || null,
                    profile.whitespace || null,
                    profile.building_size || null,
                    profile.ups_redundancy || null,
                    profile.cooling_redundancy || null,
                    profile.tier_design || null,
                    profile.pci_certified ?? null,
                    profile.iso27001_certified ?? null,
                    profile.soc2_certified ?? null,
                    profile.soc3_certified ?? null,
                    profile.cctv ?? null,
                    profile.biometric_access ?? null,
                    profile.keycard_access ?? null,
                    profile.onsite_security || null,
                    profile.onsite_technical || null,
                    profile.year_operational || null,
                    profile.tenancy_type || null,
                    profile.roof_access ?? null,
                    profile.building_floors || null,
                    profile.meet_me_room ?? null,
                    profile.ixp_count ?? null,
                    profile.peering_networks ?? null,
                    profile.network_providers ?? null,
                    profile.services_full_cabinets ?? null,
                    profile.services_partial_cabinets ?? null,
                    profile.services_shared_rackspace ?? null,
                    profile.services_cages ?? null,
                    profile.services_suites ?? null,
                    profile.services_build_to_suit ?? null,
                    profile.services_footprints ?? null,
                    profile.services_remote_hands ?? null,
                    // Ecosystem data
                    JSON.stringify(profile.ecosystem_providers || []),
                    propId
                ]);
                saveDB(db);
                scraped++;

                const ecosystemCount = profile.ecosystem_providers?.length || 0;
                console.log(`  ✓ Saved full profile:`);
                console.log(`    - ${profile.services?.length || 0} services, ${profile.certifications?.length || 0} certs`);
                console.log(`    - Specs: power=${profile.power_capacity || 'N/A'}, tier=${profile.tier_design || 'N/A'}`);
                console.log(`    - Ecosystem: ${ecosystemCount} providers`);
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
                if (SCRAPER_API_KEY) {
                    await browser.close();
                } else {
                    await browser.disconnect();
                }
                process.exit(0);
            }
            console.log(`  Error: ${err.message}`);
        }

        // Delay between properties (reduced for ScraperAPI)
        if (i < rows.length - 1) {
            const delay = 1000 + Math.random() * 1000;
            console.log(`  Waiting ${Math.round(delay/1000)}s before next property...`);
            await new Promise(r => setTimeout(r, delay));
        }
    }

    console.log(`\n=== DONE ===`);
    console.log(`Scraped ${scraped} Texas property profiles (with specs + ecosystem)`);

    if (SCRAPER_API_KEY) {
        await browser.close();
    } else {
        await browser.disconnect();
    }
}

// Parse command line args
const args = process.argv.slice(2);
let limit = null;

for (const arg of args) {
    if (arg.startsWith('--limit=')) {
        limit = parseInt(arg.split('=')[1]);
    } else if (arg === '--test') {
        limit = 1;
    }
}

scrapeTexasProfiles(limit).catch(err => {
    console.error('Fatal error:', err.message);
    process.exit(1);
});
