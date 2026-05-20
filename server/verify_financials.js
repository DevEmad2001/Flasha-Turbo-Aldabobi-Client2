
const API_URL = 'http://localhost:3001';

async function runVerification() {
  console.log('--- Verifying Financials (Cash & Expenses) ---');

  try {
    const today = new Date().toISOString().split('T')[0];

    // --- Expenses ---
    console.log('\n--- Expenses ---');
    
    // 1. Create Expense
    console.log('1. Creating Expense (Amount: 100)...');
    const expenseRes = await fetch(`${API_URL}/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description: 'Test Expense',
        amount: 100,
        category: 'Test',
        date: new Date().toISOString(),
        employeeId: 'emp1',
        employeeName: 'Test Employee'
      })
    });
    const expense = await expenseRes.json();
    if (!expense.id) throw new Error('Failed to create expense');
    console.log('Expense created:', expense.id);

    // 2. Verify in Accounting
    console.log('2. Verifying Total Expenses in Accounting...');
    const accRes = await fetch(`${API_URL}/accounting/financial?period=today`);
    const acc = await accRes.json();
    // Note: There might be other expenses, so we check if it's at least 100
    if (acc.totalExpenses < 100) throw new Error(`Total Expenses too low. Expected >= 100, got ${acc.totalExpenses}`);
    console.log(`Total Expenses verified: ${acc.totalExpenses} (Includes our 100)`);

    // 3. Update Expense
    console.log('3. Updating Expense (Amount: 100 -> 200)...');
    const updateExpRes = await fetch(`${API_URL}/expenses/${expense.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: 200,
        description: 'Updated Expense',
        category: 'Test',
        date: new Date().toISOString(),
        employeeId: 'emp1',
        employeeName: 'Test Employee'
      })
    });
    const updatedExpense = await updateExpRes.json();
    if (updatedExpense.amount !== 200) throw new Error('Failed to update expense amount');
    console.log('Expense updated.');

    // 4. Verify Accounting Update
    const accRes2 = await fetch(`${API_URL}/accounting/financial?period=today`);
    const acc2 = await accRes2.json();
    if (acc2.totalExpenses < 200) throw new Error(`Total Expenses not updated. Expected >= 200, got ${acc2.totalExpenses}`);
    console.log(`Total Expenses updated: ${acc2.totalExpenses}`);

    // 5. Delete Expense
    console.log('5. Deleting Expense...');
    const delExpRes = await fetch(`${API_URL}/expenses/${expense.id}`, {
      method: 'DELETE'
    });
    const delExpResult = await delExpRes.json();
    if (delExpResult.message !== 'Deleted') throw new Error('Failed to delete expense');
    console.log('Expense deleted.');


    // --- Cash ---
    console.log('\n--- Cash ---');

    // 1. Create Cash Entry
    console.log('1. Creating Cash Entry (Amount: 500, Type: in)...');
    const cashRes = await fetch(`${API_URL}/cash`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'in',
        amount: 500,
        description: 'Test Cash In',
        category: 'Sales',
        date: today
      })
    });
    const cash = await cashRes.json();
    if (!cash.id) throw new Error('Failed to create cash entry');
    console.log('Cash entry created:', cash.id);

    // 2. Get Cash Daily
    console.log(`2. Fetching Daily Cash for ${today}...`);
    const dailyCashRes = await fetch(`${API_URL}/cash/daily?date=${today}`);
    const dailyCash = await dailyCashRes.json();
    const foundCash = dailyCash.find(c => c.id === cash.id);
    if (!foundCash) throw new Error('Cash entry not found in daily list');
    console.log('Cash entry found.');

    // 3. Update Cash
    console.log('3. Updating Cash (Amount: 500 -> 600)...');
    const updateCashRes = await fetch(`${API_URL}/cash/${cash.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'in',
        amount: 600,
        description: 'Updated Cash In',
        category: 'Sales',
        date: today
      })
    });
    const updatedCash = await updateCashRes.json();
    if (updatedCash.amount !== 600) throw new Error('Failed to update cash amount');
    console.log('Cash updated.');

    // 4. Delete Cash
    console.log('4. Deleting Cash...');
    const delCashRes = await fetch(`${API_URL}/cash/${cash.id}`, {
      method: 'DELETE'
    });
    const delCashResult = await delCashRes.json();
    if (delCashResult.message !== 'Deleted') throw new Error('Failed to delete cash');
    console.log('Cash deleted.');

    console.log('\nSUCCESS: All Financial tests passed!');

  } catch (err) {
    console.error('\nFAILURE:', err.message);
  }
}

runVerification();
