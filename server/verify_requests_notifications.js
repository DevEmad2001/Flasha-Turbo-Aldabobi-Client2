
const API_URL = 'http://localhost:3001';

async function verify() {
  try {
    console.log('--- Starting Customer Requests & Notifications Verification ---');

    // --- Customer Requests ---
    console.log('1. Creating Customer Request...');
    const reqData = {
      customerName: "Test Customer",
      customerPhone: "0790000000",
      productDescription: "Test Product",
      quantity: 5,
      notes: "Urgent",
      date: new Date().toISOString(),
      status: "معلق",
      requestedBy: "Admin"
    };

    const reqRes = await fetch(`${API_URL}/customer-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reqData)
    });

    if (!reqRes.ok) throw new Error(`Failed to create request: ${await reqRes.text()}`);
    const createdReq = await reqRes.json();
    console.log(`Request created with ID: ${createdReq.id}`);

    console.log('2. Updating Customer Request...');
    const updateRes = await fetch(`${API_URL}/customer-requests/${createdReq.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: "قيد التوفير" })
    });
    if (!updateRes.ok) throw new Error('Failed to update request');
    console.log('Request updated.');

    console.log('3. Deleting Customer Request...');
    const delRes = await fetch(`${API_URL}/customer-requests/${createdReq.id}`, { method: 'DELETE' });
    if (!delRes.ok) throw new Error('Failed to delete request');
    console.log('Request deleted.');


    // --- Notifications ---
    console.log('4. Creating Notification...');
    const notifData = {
      type: "system",
      titleAr: "تنبيه تجريبي",
      titleEn: "Test Alert",
      messageAr: "هذا تنبيه تجريبي",
      messageEn: "This is a test alert",
      date: new Date().toISOString(),
      isRead: false,
      priority: "medium"
    };

    const notifRes = await fetch(`${API_URL}/notifications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(notifData)
    });

    if (!notifRes.ok) throw new Error(`Failed to create notification: ${await notifRes.text()}`);
    const createdNotif = await notifRes.json();
    console.log(`Notification created with ID: ${createdNotif.id}`);

    console.log('5. Marking Notification as Read...');
    const readRes = await fetch(`${API_URL}/notifications/${createdNotif.id}/read`, {
      method: 'PATCH'
    });
    if (!readRes.ok) throw new Error('Failed to mark notification read');
    console.log('Notification marked read.');

    console.log('6. Deleting Notification...');
    const delNotifRes = await fetch(`${API_URL}/notifications/${createdNotif.id}`, { method: 'DELETE' });
    if (!delNotifRes.ok) throw new Error('Failed to delete notification');
    console.log('Notification deleted.');

    console.log('--- Verification Successful ---');

  } catch (error) {
    console.error('Verification Failed:', error);
    process.exit(1);
  }
}

verify();
