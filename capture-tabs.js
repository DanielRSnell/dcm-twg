const fs = require('fs');
const path = require('path');

const BASE_URL = 'https://www.datacentermap.com';
const EXAMPLE_PROFILE = '/usa/texas/dallas/4025-midway-road/';

const TABS = [
    { name: 'overview', path: '' },
    { name: 'specs', path: 'specs/' },
    { name: 'ecosystem', path: 'ecosystem/' },
    { name: 'location', path: 'location/' },
    { name: 'gallery', path: 'gallery/' }
];

async function captureTabs() {
    for (const tab of TABS) {
        const url = `${BASE_URL}${EXAMPLE_PROFILE}${tab.path}`;
        console.log(`\nFetching ${tab.name}: ${url}`);

        try {
            const res = await fetch(url, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                }
            });

            if (!res.ok) {
                console.log(`  HTTP ${res.status}`);
                continue;
            }

            const html = await res.text();
            const outPath = path.join(__dirname, 'examples', `profile-${tab.name}.html`);
            fs.writeFileSync(outPath, html);
            console.log(`  Saved to examples/profile-${tab.name}.html (${html.length} bytes)`);
        } catch (err) {
            console.log(`  Error: ${err.message}`);
        }

        // Small delay between requests
        await new Promise(r => setTimeout(r, 1500));
    }

    console.log('\nDone! Check the examples folder.');
}

captureTabs().catch(err => {
    console.error('Fatal error:', err.message);
    process.exit(1);
});
