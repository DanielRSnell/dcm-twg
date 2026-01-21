const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'data', 'datacenters.db');
const CSV_PATH = path.join(__dirname, '..', 'data', 'texas-datacenters.csv');

async function exportCSV() {
    const SQL = await initSqlJs();
    const buffer = fs.readFileSync(DB_PATH);
    const db = new SQL.Database(buffer);

    const results = db.exec(`
        SELECT
            p.name,
            p.company,
            p.address,
            p.city,
            p.zip,
            p.state,
            p.country,
            p.services,
            p.certifications,
            p.description,
            p.site_code,
            p.operator_hq,
            p.website_url,
            p.latitude,
            p.longitude,
            p.href
        FROM properties p
        JOIN cities c ON p.city_id = c.id
        JOIN states s ON c.state_id = s.id
        WHERE s.name = 'Texas' AND p.scraped_profile = 1
        ORDER BY p.city, p.name
    `);

    const rows = results[0]?.values || [];
    console.log(`Exporting ${rows.length} records...`);

    const headers = [
        'Data Center',
        'Operator',
        'Address',
        'City',
        'Zip Code',
        'State',
        'Country',
        'Services',
        'Certifications',
        'Site Code',
        'Operator HQ',
        'Website URL',
        'Latitude',
        'Longitude',
        'Profile URL'
    ];

    function escapeCSV(val) {
        if (val === null || val === undefined) return '';
        const str = String(val);
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
            return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
    }

    function parseJSON(str) {
        try {
            const arr = JSON.parse(str || '[]');
            return arr.join('; ');
        } catch (e) {
            return '';
        }
    }

    function cleanHQ(str) {
        if (!str) return '';
        // Remove "Data Centers" and number suffix
        return str.replace(/Data Centers\d*$/, '').trim();
    }

    function cleanSiteCode(str) {
        if (!str) return '';
        // Remove "Headquartered" suffix
        return str.replace(/Headquartered.*$/, '').trim();
    }

    const csvRows = [headers.join(',')];

    for (const row of rows) {
        const [name, company, address, city, zip, state, country, services, certs, description, siteCode, operatorHq, websiteUrl, lat, lng, href] = row;

        const csvRow = [
            escapeCSV(name),
            escapeCSV(company),
            escapeCSV(address),
            escapeCSV(city),
            escapeCSV(zip),
            escapeCSV(state),
            escapeCSV(country),
            escapeCSV(parseJSON(services)),
            escapeCSV(parseJSON(certs)),
            escapeCSV(cleanSiteCode(siteCode)),
            escapeCSV(cleanHQ(operatorHq)),
            escapeCSV(websiteUrl),
            escapeCSV(lat),
            escapeCSV(lng),
            escapeCSV(href)
        ];

        csvRows.push(csvRow.join(','));
    }

    fs.writeFileSync(CSV_PATH, csvRows.join('\n'));
    console.log(`CSV exported to: ${CSV_PATH}`);
    console.log(`Total records: ${rows.length}`);

    db.close();
}

exportCSV().catch(console.error);
