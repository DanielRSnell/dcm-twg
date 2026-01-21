const puppeteer = require('puppeteer-core');

async function checkStorage() {
    console.log('Connecting to browser on port 9224...');
    const browser = await puppeteer.connect({
        browserURL: 'http://127.0.0.1:9224',
        defaultViewport: null
    });

    const pages = await browser.pages();
    let page = pages.find(p => p.url().includes('datacentermap')) || pages[0];

    // Navigate to the site if not already there
    if (!page.url().includes('datacentermap')) {
        console.log('Navigating to datacentermap.com...');
        await page.goto('https://www.datacentermap.com/usa/', { waitUntil: 'networkidle2' });
    }

    console.log('\nCurrent URL:', page.url());

    // Get cookies
    console.log('\n=== COOKIES ===');
    const cookies = await page.cookies();
    if (cookies.length === 0) {
        console.log('No cookies found');
    } else {
        cookies.forEach(c => {
            console.log(`\n${c.name}:`);
            console.log(`  Value: ${c.value}`);
            console.log(`  Domain: ${c.domain}`);
            console.log(`  Expires: ${c.expires ? new Date(c.expires * 1000).toISOString() : 'Session'}`);
        });
    }

    // Get localStorage
    console.log('\n=== LOCAL STORAGE ===');
    const localStorage = await page.evaluate(() => {
        const items = {};
        for (let i = 0; i < window.localStorage.length; i++) {
            const key = window.localStorage.key(i);
            items[key] = window.localStorage.getItem(key);
        }
        return items;
    });

    if (Object.keys(localStorage).length === 0) {
        console.log('No localStorage items');
    } else {
        Object.entries(localStorage).forEach(([key, value]) => {
            console.log(`\n${key}:`);
            console.log(`  ${value.substring(0, 200)}${value.length > 200 ? '...' : ''}`);
        });
    }

    // Get sessionStorage
    console.log('\n=== SESSION STORAGE ===');
    const sessionStorage = await page.evaluate(() => {
        const items = {};
        for (let i = 0; i < window.sessionStorage.length; i++) {
            const key = window.sessionStorage.key(i);
            items[key] = window.sessionStorage.getItem(key);
        }
        return items;
    });

    if (Object.keys(sessionStorage).length === 0) {
        console.log('No sessionStorage items');
    } else {
        Object.entries(sessionStorage).forEach(([key, value]) => {
            console.log(`\n${key}:`);
            console.log(`  ${value.substring(0, 200)}${value.length > 200 ? '...' : ''}`);
        });
    }

    // Check IndexedDB databases
    console.log('\n=== INDEXED DB ===');
    const indexedDBs = await page.evaluate(async () => {
        if (!window.indexedDB.databases) return 'databases() not supported';
        const dbs = await window.indexedDB.databases();
        return dbs.map(db => db.name);
    });
    console.log('Databases:', indexedDBs);

    await browser.disconnect();
}

checkStorage().catch(err => {
    console.error('Error:', err.message);
    process.exit(1);
});
