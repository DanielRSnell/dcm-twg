# DCM-TWG: Datacenter Map Scraper

## Project Overview
Web scraper for collecting datacenter information from https://www.datacentermap.com. Currently focused on Texas datacenters with full specs and ecosystem data.

## Quick Start

### Prerequisites
- Node.js
- Chromium/Chrome browser (for non-proxy scraping)
- ScraperAPI key (recommended for proxy rotation)

### Install Dependencies
```bash
npm install
```

### Run Scraper with ScraperAPI (Recommended)
```bash
SCRAPER_API_KEY=your_key_here node src/scrape-profiles.js
```

### Run Scraper with Local Browser
```bash
# Start headless browser
chromium --headless --remote-debugging-port=9222 --no-first-run --user-data-dir=/tmp/chromium-scraper &

# Run scraper
node src/scrape-profiles.js
```

### Test Mode (Single Property)
```bash
SCRAPER_API_KEY=your_key node src/scrape-profiles.js --test
# or
SCRAPER_API_KEY=your_key node src/scrape-profiles.js --limit=5
```

## Project Structure

```
dcm-twg/
├── src/
│   ├── scrape.js           # Main hierarchy scraper (states → cities → properties)
│   ├── scrape-profiles.js  # Profile enricher (overview + specs + ecosystem)
│   ├── export-texas.js     # Export Texas data to CSV
│   ├── status.js           # Database status checker
│   └── check-storage.js    # Browser storage inspector
├── data/
│   ├── datacenters.db      # SQLite database
│   ├── texas-export.csv    # Latest Texas export
│   ├── usa-states.json     # US states reference
│   └── countries.json      # Countries reference
├── examples/               # Sample HTML pages for reference
│   ├── overview.html
│   ├── specs.html
│   └── ecosystem.html
└── CLAUDE.md
```

## Database Schema

### Tables

**states**
- id, name, href, datacenter_count, scraped_cities (flag)

**cities**
- id, state_id, name, href, datacenter_count, scraped_properties (flag)

**properties** (main data table)
- Basic: id, city_id, name, href, company, address
- Location: zip, city, state, country, latitude, longitude
- Profile: website_url, services (JSON), description, certifications (JSON)
- Operator: site_code, operator_hq, parent_facility
- Specs - Capacity: power_capacity, whitespace, building_size
- Specs - Power: ups_redundancy, cooling_redundancy
- Specs - Compliance: tier_design, pci_certified, iso27001_certified, soc2_certified, soc3_certified
- Specs - Security: cctv, biometric_access, keycard_access, onsite_security, onsite_technical
- Specs - Building: year_operational, tenancy_type, roof_access, building_floors
- Specs - Amenities: meet_me_room
- Specs - Stats: ixp_count, peering_networks, network_providers
- Services: services_full_cabinets, services_partial_cabinets, services_shared_rackspace, services_cages, services_suites, services_build_to_suit, services_footprints, services_remote_hands
- Ecosystem: ecosystem_providers (JSON)
- Media: gallery_images (JSON), nearest_datacenters (JSON)
- Flags: scraped_profile (0/1)

## Common Tasks

### Check Database Status
```bash
node src/status.js
```

### Export Texas to CSV
```bash
node src/export-texas.js
# Output: data/texas-export.csv
```

### Scrape a Different State
Modify `scrape-profiles.js` line ~511 to change the state filter:
```javascript
WHERE s.name = 'California'  // Change from 'Texas'
```

### Reset Properties for Re-scraping
```javascript
// Reset all Texas properties missing specs
db.run(`
    UPDATE properties SET scraped_profile = 0
    WHERE id IN (
        SELECT p.id FROM properties p
        JOIN cities c ON p.city_id = c.id
        JOIN states s ON c.state_id = s.id
        WHERE s.name = 'Texas'
        AND p.power_capacity IS NULL
    )
`);
```

## Scraping Flow

1. **scrape.js** - Hierarchical navigation
   - Fetches all 50 US states from `/usa/`
   - For each state, retrieves cities with datacenter counts
   - For each city, scrapes property cards
   - Stores in SQLite with hierarchy (states → cities → properties)

2. **scrape-profiles.js** - Profile enrichment
   - For each property, visits 3 pages:
     - Overview: `/usa/texas/dallas/property-name/`
     - Specs: `/usa/texas/dallas/property-name/specs/`
     - Ecosystem: `/usa/texas/dallas/property-name/ecosystem/`
   - Extracts detailed specs, certifications, security, services
   - Saves to database after each property (resumable)

## Rate Limiting

- **With ScraperAPI**: Automatic IP rotation, minimal delays (0.5s between tabs, 1-2s between properties)
- **Without proxy**: Higher delays (1-2s between tabs, 3-5s between properties), may get rate limited
- Rate limit detection: Redirects to `/research/limited` triggers graceful exit
- Progress is saved after each property, so scraping can resume

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| SCRAPER_API_KEY | ScraperAPI key for proxy rotation | (none) |
| BROWSER_PORT | Port for remote browser debugging | 9222 |

## Data Notes

- Not all datacenters have specs/ecosystem data on the site
- Texas: 410 properties, ~158 with specs data, ~23 with ecosystem providers
- JSON fields (services, certifications, ecosystem_providers) are flattened to semicolon-separated strings in CSV export
