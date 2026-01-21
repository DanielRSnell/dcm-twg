const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'data', 'datacenters.db');

async function checkStatus() {
    const SQL = await initSqlJs();
    const buffer = fs.readFileSync(DB_PATH);
    const db = new SQL.Database(buffer);

    const states = db.exec('SELECT COUNT(*) FROM states')[0]?.values[0][0] || 0;
    const statesScraped = db.exec('SELECT COUNT(*) FROM states WHERE scraped_cities = 1')[0]?.values[0][0] || 0;
    const cities = db.exec('SELECT COUNT(*) FROM cities')[0]?.values[0][0] || 0;
    const citiesScraped = db.exec('SELECT COUNT(*) FROM cities WHERE scraped_properties = 1')[0]?.values[0][0] || 0;
    const properties = db.exec('SELECT COUNT(*) FROM properties')[0]?.values[0][0] || 0;

    // Check profile scraping progress
    let profilesScraped = 0;
    try {
        profilesScraped = db.exec('SELECT COUNT(*) FROM properties WHERE scraped_profile = 1')[0]?.values[0][0] || 0;
    } catch (e) { }

    console.log('=== DATABASE STATUS ===');
    console.log(`States: ${statesScraped}/${states} scraped for cities`);
    console.log(`Cities: ${citiesScraped}/${cities} scraped for properties`);
    console.log(`Properties: ${properties}`);
    console.log(`Profiles enriched: ${profilesScraped}/${properties}`);

    // Texas-specific stats
    const texasProps = db.exec(`
        SELECT COUNT(*) FROM properties p
        JOIN cities c ON p.city_id = c.id
        JOIN states s ON c.state_id = s.id
        WHERE s.name = 'Texas'
    `)[0]?.values[0][0] || 0;

    let texasProfilesScraped = 0;
    try {
        texasProfilesScraped = db.exec(`
            SELECT COUNT(*) FROM properties p
            JOIN cities c ON p.city_id = c.id
            JOIN states s ON c.state_id = s.id
            WHERE s.name = 'Texas' AND p.scraped_profile = 1
        `)[0]?.values[0][0] || 0;
    } catch (e) { }

    console.log(`\nTexas: ${texasProfilesScraped}/${texasProps} profiles enriched`);

    // Show sample enriched record
    try {
        const sample = db.exec(`
            SELECT name, company, city, state, services, certifications, site_code
            FROM properties
            WHERE scraped_profile = 1 AND services != '[]'
            LIMIT 1
        `);
        if (sample[0]?.values.length > 0) {
            const [name, company, city, state, services, certs, siteCode] = sample[0].values[0];
            console.log('\n=== SAMPLE ENRICHED RECORD ===');
            console.log(`Name: ${name}`);
            console.log(`Company: ${company}`);
            console.log(`Location: ${city}, ${state}`);
            console.log(`Services: ${services}`);
            console.log(`Certifications: ${certs}`);
            console.log(`Site Code: ${siteCode}`);
        }
    } catch (e) { }

    db.close();
}

checkStatus().catch(console.error);
