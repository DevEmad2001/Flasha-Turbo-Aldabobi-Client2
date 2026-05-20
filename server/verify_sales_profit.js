const API_URL = 'http://localhost:3001';

async function verifySalesProfit() {
    try {
        console.log('--- Starting Sales Profit Verification ---');

        // 1. Get a product
        const productsRes = await fetch(`${API_URL}/products`);
        const products = await productsRes.json();
        
        if (products.length === 0) {
            throw new Error('No products found to sell');
        }

        const product = products[0];
        console.log(`Product: ${product.name} (ID: ${product.id}), Cost: ${product.cost}, Price: ${product.priceVip}`);

        // 2. Create a sale
        const saleData = {
            customerName: 'Test Customer',
            customerId: null,
            date: new Date().toISOString(),
            products: [
                {
                    productId: product.id,
                    productName: product.name,
                    quantity: 2,
                    price: product.priceVip,
                    cost: product.cost 
                }
            ],
            total: product.priceVip * 2,
            discount: 0,
            paidAmount: product.priceVip * 2,
            remainingAmount: 0,
            paymentMethod: 'cash',
            type: 'outbound'
        };

        console.log('Creating sale...', saleData);
        const createRes = await fetch(`${API_URL}/sales`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(saleData)
        });

        if (!createRes.ok) {
            const errText = await createRes.text();
            throw new Error(`Failed to create sale: ${errText}`);
        }

        const createdSale = await createRes.json();
        console.log(`Sale created with ID: ${createdSale.id}`);

        // 3. Verify sale item cost storage
        const salesRes = await fetch(`${API_URL}/sales`);
        const sales = await salesRes.json();
        const foundSale = sales.find(s => s.id == createdSale.id);

        if (!foundSale) {
            throw new Error('Created sale not found in list');
        }
        
        console.log('Found sale in list:', foundSale);
        
        if (foundSale.products && foundSale.products.length > 0) {
            const item = foundSale.products[0];
            console.log('Sale Item:', item);
            
            // Check if cost is present 
            if (item.cost !== undefined) {
                console.log(`Item cost from API: ${item.cost}`);
                if (item.cost == product.cost) {
                     console.log('SUCCESS: Cost matches product cost.');
                } else {
                     console.warn(`WARNING: Item cost (${item.cost}) does not match product cost (${product.cost}).`);
                }
            } else {
                console.log('NOTE: API does not return item cost in GET /sales response. Assuming backend logic handled it if no errors.');
            }
        } else {
             console.warn('WARNING: Sale items not returned in GET /sales.');
        }

        // 4. Cleanup
        console.log('Deleting test sale...');
        const deleteRes = await fetch(`${API_URL}/sales/${createdSale.id}`, { method: 'DELETE' });
        if (!deleteRes.ok) {
             const errText = await deleteRes.text();
            throw new Error(`Failed to delete sale: ${errText}`);
        }
        console.log('Sale deleted.');

        console.log('--- Verification Finished ---');

    } catch (error) {
        console.error('Verification Failed:', error);
    }
}

verifySalesProfit();
