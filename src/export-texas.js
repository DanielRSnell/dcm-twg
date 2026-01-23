const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'data', 'datacenters.db');
const OUTPUT_PATH = path.join(__dirname, '..', 'data', 'texas-export.csv');

async function exportTexas() {
    const SQL = await initSqlJs();
    const buffer = fs.readFileSync(DB_PATH);
    const db = new SQL.Database(buffer);

    const result = db.exec(`
        SELECT
            p.name,
            p.company,
            p.address,
            p.zip,
            p.city,
            p.state,
            p.country,
            p.website_url,
            p.description,
            p.services,
            p.certifications,
            p.site_code,
            p.operator_hq,
            p.latitude,
            p.longitude,
            p.power_capacity,
            p.whitespace,
            p.building_size,
            p.ups_redundancy,
            p.cooling_redundancy,
            p.tier_design,
            p.pci_certified,
            p.iso27001_certified,
            p.soc2_certified,
            p.soc3_certified,
            p.cctv,
            p.biometric_access,
            p.keycard_access,
            p.onsite_security,
            p.onsite_technical,
            p.year_operational,
            p.tenancy_type,
            p.roof_access,
            p.building_floors,
            p.meet_me_room,
            p.ixp_count,
            p.peering_networks,
            p.network_providers,
            p.services_full_cabinets,
            p.services_partial_cabinets,
            p.services_shared_rackspace,
            p.services_cages,
            p.services_suites,
            p.services_build_to_suit,
            p.services_footprints,
            p.services_remote_hands,
            p.ecosystem_providers,
            p.gallery_images,
            p.nearest_datacenters,
            p.parent_facility,
            p.href
        FROM properties p
        JOIN cities c ON p.city_id = c.id
        JOIN states s ON c.state_id = s.id
        WHERE s.name = 'Texas'
        ORDER BY p.city, p.name
    `);

    if (!result[0]) {
        console.log('No data found');
        return;
    }

    const columns = result[0].columns;
    const rows = result[0].values;

    // Flatten JSON columns into semicolon-separated strings
    const flattenJson = (val) => {
        if (!val) return '';
        try {
            const arr = JSON.parse(val);
            if (Array.isArray(arr)) {
                // If array of objects (like ecosystem_providers), extract names
                if (arr.length > 0 && typeof arr[0] === 'object') {
                    return arr.map(item => item.name || JSON.stringify(item)).join('; ');
                }
                return arr.join('; ');
            }
            return val;
        } catch (e) {
            return val;
        }
    };

    // Columns that contain JSON arrays
    const jsonColumns = ['services', 'certifications', 'ecosystem_providers', 'gallery_images', 'nearest_datacenters'];

    // CSV escape function
    const escape = (val) => {
        if (val === null || val === undefined) return '';
        const str = String(val);
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
            return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
    };

    // Build CSV with flattened data
    let csv = columns.map(escape).join(',') + '\n';

    for (const row of rows) {
        const flatRow = row.map((val, idx) => {
            const colName = columns[idx];
            if (jsonColumns.includes(colName)) {
                return flattenJson(val);
            }
            return val;
        });
        csv += flatRow.map(escape).join(',') + '\n';
    }

    fs.writeFileSync(OUTPUT_PATH, csv);
    console.log(`Exported ${rows.length} Texas properties to ${OUTPUT_PATH}`);
    console.log(`Columns: ${columns.length}`);

    db.close();
}

exportTexas().catch(console.error);
