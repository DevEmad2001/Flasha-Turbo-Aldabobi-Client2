
const API_URL = 'http://localhost:3001';

async function verifyAccounting() {
  try {
    console.log('--- Starting Accounting API Verification ---');

    const endpoints = [
      '/accounting/financial?period=thisMonth',
      '/accounting/inventory',
      '/accounting/expenses-breakdown?period=thisMonth',
      '/accounting/revenue-breakdown?period=thisMonth',
      '/accounting/monthly-performance'
    ];

    for (const endpoint of endpoints) {
      console.log(`Testing ${endpoint}...`);
      const res = await fetch(`${API_URL}${endpoint}`);
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Failed ${endpoint}: ${res.status} ${text}`);
      }
      const data = await res.json();
      console.log(`Success ${endpoint}:`, Array.isArray(data) ? `Array[${data.length}]` : 'Object');
      if (endpoint.includes('financial')) {
          console.log('Financial Summary:', JSON.stringify(data, null, 2));
      }
    }

    console.log('--- Accounting Verification Successful ---');

  } catch (error) {
    console.error('Accounting Verification Failed:', error);
  }
}

verifyAccounting();
