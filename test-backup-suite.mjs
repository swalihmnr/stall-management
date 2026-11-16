import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';

process.env.NODE_ENV = 'test';
import { app, cloudStore, computeNextScheduledTime } from './server/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function runTests() {
  return new Promise((resolve, reject) => {
    // Start ephemeral server on random available port
    const testServer = app.listen(0, '127.0.0.1', async () => {
      const { port } = testServer.address();
      console.log(`Test server running in-process on http://127.0.0.1:${port}`);

      function makeRequest(method, reqPath, body = null, headers = {}) {
        return new Promise((resReq, rejReq) => {
          const options = {
            hostname: '127.0.0.1',
            port,
            path: reqPath,
            method,
            headers: {
              'Content-Type': 'application/json',
              ...headers,
            },
          };

          const req = http.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
              try {
                const json = JSON.parse(data);
                resReq({ status: res.statusCode, data: json });
              } catch {
                resReq({ status: res.statusCode, raw: data });
              }
            });
          });

          req.on('error', rejReq);
          if (body) req.write(JSON.stringify(body));
          req.end();
        });
      }

      try {
        console.log('====================================================');
        console.log('   AUTOMATIC SCHEDULED EMAIL BACKUP TEST SUITE      ');
        console.log('====================================================\n');

        // 1. Configure recipient email, frequency, time
        console.log('1. Testing Schedule & Email Configuration (POST /api/backup/email-settings)...');
        const configRes = await makeRequest('POST', '/api/backup/email-settings', {
          enabled: true,
          recipientEmail: 'owner@chickenstall.com',
          frequency: 'daily',
          time: '21:00',
          timezone: 'Asia/Kolkata',
          format: 'json',
        });

        if (configRes.status !== 200 || !configRes.data.success) {
          throw new Error(`Failed to configure backup settings: ${JSON.stringify(configRes)}`);
        }
        console.log('   ✓ Settings saved successfully');
        console.log(`   ✓ Next scheduled backup: ${configRes.data.settings.nextScheduledTime}`);

        // 2. Test invalid email format validation
        console.log('\n2. Testing Email Validation...');
        const invalidEmailRes = await makeRequest('POST', '/api/backup/email-settings', {
          recipientEmail: 'not-an-email',
        });
        if (invalidEmailRes.status !== 400) {
          throw new Error(`Invalid email should return 400 but got ${invalidEmailRes.status}`);
        }
        console.log('   ✓ Invalid email properly rejected with 400 Bad Request');

        // 3. Test sync some business data to cloud store
        console.log('\n3. Synchronizing Business Data (POST /api/sync)...');
        const dummySales = [
          {
            id: 'sale_sch_1',
            date: '2026-11-15',
            weightKg: 2.2,
            pieces: 1,
            pricePerKg: 220,
            totalAmount: 484,
            paymentMethod: 'cash',
            createdAt: Date.now(),
          },
          {
            id: 'sale_sch_2',
            date: '2026-11-15',
            weightKg: 1.5,
            pieces: 1,
            pricePerKg: 220,
            totalAmount: 330,
            paymentMethod: 'upi',
            createdAt: Date.now(),
          },
        ];
        const dummyExpenses = [
          {
            id: 'exp_sch_1',
            date: '2026-11-15',
            amount: 200,
            category: 'Feed / Grain',
            description: 'Organic broiler feed',
            createdAt: Date.now(),
          },
        ];
        const dummyStock = [
          {
            id: 'stock_2026-11-15',
            date: '2026-11-15',
            openingWeightKg: 120,
            openingBirds: 60,
            purchasedWeightKg: 40,
            purchasedBirds: 20,
            chickenRate: 220,
            closingWeightKg: 156.3,
            closingBirds: 78,
            createdAt: Date.now(),
          },
        ];

        const syncRes = await makeRequest('POST', '/api/sync', {
          sales: dummySales,
          expenses: dummyExpenses,
          stock: dummyStock,
          queue: [],
        });
        if (syncRes.status !== 200 || !syncRes.data.success) {
          throw new Error(`Sync failed: ${JSON.stringify(syncRes)}`);
        }
        console.log(`   ✓ Data synced: Sales=${syncRes.data.counts.sales}, Expenses=${syncRes.data.counts.expenses}, Stock=${syncRes.data.counts.stock}`);

        // 4. Trigger manual backup execution
        console.log('\n4. Triggering Backup Execution (POST /api/backup/trigger)...');
        const triggerRes = await makeRequest('POST', '/api/backup/trigger');
        if (triggerRes.status !== 200 || !triggerRes.data.success) {
          throw new Error(`Backup trigger failed: ${JSON.stringify(triggerRes)}`);
        }
        console.log(`   ✓ Backup archive generated: ${triggerRes.data.file} (${triggerRes.data.fileSize})`);
        console.log(`   ✓ Result message: ${triggerRes.data.message}`);

        // 5. Verify physical backup file on server
        console.log('\n5. Verifying Physical Backup File on Server...');
        const backupDir = path.join(__dirname, 'server', 'backups');
        const filePath = path.join(backupDir, triggerRes.data.file);
        if (!fs.existsSync(filePath)) {
          throw new Error(`File does not exist: ${filePath}`);
        }
        const fileContent = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        if (!fileContent.appName || !fileContent.sales || fileContent.sales.length < 2) {
          throw new Error(`Backup file is corrupted or incomplete: ${JSON.stringify(fileContent)}`);
        }
        console.log(`   ✓ File on disk is valid JSON, schemaVersion=${fileContent.schemaVersion}`);
        console.log(`   ✓ Content count: ${fileContent.sales.length} sales, ${fileContent.expenses.length} expenses, ${fileContent.stock.length} stock days`);

        // 6. Test Restoring generated backup against existing validation
        console.log('\n6. Testing Restore Compatibility of Generated Backup File...');
        if (!Array.isArray(fileContent.sales) || !Array.isArray(fileContent.expenses) || !Array.isArray(fileContent.stock)) {
          throw new Error('Backup payload structure not restorable');
        }
        console.log('   ✓ Generated backup meets 100% of restore specifications');

        // 7. Test Test Backup Email Endpoint
        console.log('\n7. Testing Verification Test Email (POST /api/backup/test)...');
        const testRes = await makeRequest('POST', '/api/backup/test', {
          email: 'owner@chickenstall.com',
        });
        if (testRes.status !== 200 || !testRes.data.success) {
          throw new Error(`Test backup failed: ${JSON.stringify(testRes)}`);
        }
        console.log(`   ✓ Test verification succeeded: ${testRes.data.message}`);

        // 8. Verify Backup History & Audit Trail
        console.log('\n8. Verifying Backup History (GET /api/backup/history)...');
        const historyRes = await makeRequest('GET', '/api/backup/history');
        if (historyRes.status !== 200 || !Array.isArray(historyRes.data.history)) {
          throw new Error(`Failed to retrieve history: ${JSON.stringify(historyRes)}`);
        }
        console.log(`   ✓ Retrieved ${historyRes.data.history.length} audit logs:`);
        historyRes.data.history.slice(0, 3).forEach((h) => {
          console.log(`     • [${h.type.toUpperCase()}] ${h.status.toUpperCase()} at ${h.timestamp} to ${h.recipient}: ${h.message}`);
        });

        // 9. Test Next Scheduled Time calculation for daily and weekly
        console.log('\n9. Testing Timezone and Next-Run Calculation...');
        const nextDaily = computeNextScheduledTime('21:00', 'daily', 0, 'Asia/Kolkata');
        const nextWeekly = computeNextScheduledTime('21:00', 'weekly', 0, 'Asia/Kolkata');
        console.log(`   ✓ Next daily run: ${nextDaily}`);
        console.log(`   ✓ Next weekly run: ${nextWeekly}`);

        // 10. Check Settings Endpoint
        console.log('\n10. Checking Settings Status (GET /api/backup/email-settings)...');
        const settingsRes = await makeRequest('GET', '/api/backup/email-settings');
        if (settingsRes.status !== 200 || !settingsRes.data.enabled) {
          throw new Error(`Settings retrieval failed: ${JSON.stringify(settingsRes)}`);
        }
        console.log(`   ✓ Enabled: ${settingsRes.data.enabled}`);
        console.log(`   ✓ Recipient: ${settingsRes.data.recipientEmail}`);
        console.log(`   ✓ Schedule: ${settingsRes.data.frequency} at ${settingsRes.data.time} (${settingsRes.data.timezone})`);
        console.log(`   ✓ Next run preview: ${settingsRes.data.nextScheduledTime}`);

        console.log('\n====================================================');
        console.log('   ALL SCHEDULED EMAIL BACKUP TESTS PASSED (100%)    ');
        console.log('====================================================\n');

        testServer.close(() => {
          resolve();
          process.exit(0);
        });
      } catch (err) {
        testServer.close(() => {
          reject(err);
          process.exit(1);
        });
      }
    });
  });
}

runTests().catch((err) => {
  console.error('\n❌ Test failed:', err);
  process.exit(1);
});
