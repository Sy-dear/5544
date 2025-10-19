const express = require('express');
const fs = require('fs');
const cors = require('cors');

// ดึง connection กลางจาก db.js
const { db, getThaiISOString} = require('./db');

const app = express();
const port = 5003;

// ตรวจสอบว่าไฟล์ฐานข้อมูลมีอยู่หรือไม่
// (จริงๆ ถ้า db.js เปิดได้ก็ใช้ได้แล้ว แต่เช็คเพิ่มก็ได้)
const dbPath = './pokdeng.db';
if (!fs.existsSync(dbPath)) {
    console.error('Database file not found:', dbPath);
    process.exit(1);
}

console.log('Connected to SQLite database via shared db.js');


// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors({
    origin: ['http://localhost:5002', 'http://103.40.119.83:5002', 'https://admin.sydear.space'],
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
}));

// ล็อกทุก request เพื่อ debug
app.use((req, res, next) => {
    const timestamp = getThaiISOString();
    console.log(`[${timestamp}] ${req.method} ${req.url}`);
    console.log('Headers:', req.headers);
    if (req.body && Object.keys(req.body).length > 0) {
        console.log('Body:', req.body);
    }
    next();
});

// ฟังก์ชันตรวจสอบว่าตารางมีอยู่หรือไม่
async function tableExists(tableName) {
    return new Promise((resolve, reject) => {
        db.get("SELECT name FROM sqlite_master WHERE type='table' AND name=?", [tableName], (err, row) => {
            if (err) reject(new Error(`Failed to check table ${tableName}: ${err.message}`));
            else resolve(!!row);
        });
    });
}

// ฟังก์ชันลบข้อมูลจากตาราง
async function deleteFromTable(tableName, condition = '') {
    return new Promise((resolve, reject) => {
        const query = condition ? `DELETE FROM ${tableName} WHERE ${condition}` : `DELETE FROM ${tableName}`;
        db.run(query, [], function(err) {
            if (err) reject(new Error(`Failed to delete from ${tableName}: ${err.message}`));
            else resolve(this.changes);
        });
    });
}

// ฟังก์ชันอัปเดตข้อมูลในตาราง
async function updateTable(tableName, setClause, condition = '') {
    return new Promise((resolve, reject) => {
        const query = condition ? `UPDATE ${tableName} SET ${setClause} WHERE ${condition}` : `UPDATE ${tableName} SET ${setClause}`;
        db.run(query, [], function(err) {
            if (err) reject(new Error(`Failed to update ${tableName}: ${err.message}`));
            else resolve(this.changes);
        });
    });
}

// ฟังก์ชันนับจำนวนแถวในตาราง
async function countRows(tableName) {
    return new Promise((resolve, reject) => {
        db.get(`SELECT COUNT(*) as count FROM ${tableName}`, [], (err, row) => {
            if (err) reject(new Error(`Failed to count rows in ${tableName}: ${err.message}`));
            else resolve(row.count);
        });
    });
}

// ฟังก์ชันดึงข้อมูลสถิติฐานข้อมูล - อัปเดตตามตารางจริง
async function getDatabaseStats() {
    const stats = {};
    const realTables = [
        'Users', 'Slip', 'Bet', 'Bets', 'Rounds', 'Summary', 
        'TransactionHistory', 'Log', 'Admins', 'LineTokens',
        'CodeUsageHistory', 'promo_codes', 'code_usage_history', 
        'CodeUsage', 'RedeemCodes_new', 'RedeemCodes', 
        'PromoCodes_new', 'PromoCodes', 'redeem_codes'
    ];
    
    for (const table of realTables) {
        if (await tableExists(table)) {
            stats[table] = await countRows(table);
        }
    }
    
    return stats;
}

// HTML Page สำหรับ cleanup interface - เพิ่มปุ่ม Kill Switch
const cleanupHTML = `
<!DOCTYPE html>
<html lang="th">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>ระบบจัดการฐานข้อมูล - Pokdeng Cleanup</title>
    <script src="https://cdn.jsdelivr.net/npm/axios@1.4.0/dist/axios.min.js"></script>
    <script src="https://cdn.jsdelivr.net/npm/sweetalert2@11"></script>
    <style>
        :root {
            --surface: #ffffff;
            --surface-2: #f8fafc;
            --text: #0f172a;
            --muted: #64748b;
            --ring: #6366f1;
            --shadow: 0 10px 30px rgba(2, 6, 23, 0.12);

            --danger: #ef4444;
            --danger-600: #dc2626;
            --warning: #f59e0b;
            --info: #3b82f6;
            --teal: #14b8a6;
            --purple: #8b5cf6;
            --orange: #f97316;
            --red: #ef4444;
            --maroon: #991b1b;
            --grey: #6b7280;
        }

        /* Dark mode */
        @media (prefers-color-scheme: dark) {
            :root {
                --surface: #0b1220;
                --surface-2: #0f172a;
                --text: #e5e7eb;
                --muted: #94a3b8;
                --shadow: 0 20px 40px rgba(0,0,0,0.45);
            }
        }

        html, body { height: 100%; }
        body {
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            margin: 0;
            padding: 24px;
            min-height: 100vh;
            color: var(--text);
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%) fixed;
            background-size: cover;
        }

        .container {
            max-width: 1040px;
            margin: 0 auto;
            background: var(--surface);
            border-radius: 16px;
            padding: 28px;
            box-shadow: var(--shadow);
            border: 1px solid rgba(100,116,139,0.15);
        }

        header.page-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 12px;
            margin-bottom: 18px;
        }
        h1 {
            font-size: 28px;
            line-height: 1.2;
            margin: 0;
        }
        p.subtle {
            color: var(--muted);
            margin: 6px 0 0 0;
            font-size: 14px;
        }

        .warning {
            background: #fff7ed;
            border: 1px solid #fdba74;
            color: #9a3412;
            border-radius: 12px;
            padding: 14px 16px;
            margin: 16px 0 24px 0;
        }

        .kill-switch-section {
            background: linear-gradient(135deg, #ef4444, #b91c1c);
            color: #fff;
            border-radius: 14px;
            padding: 18px;
            margin: 8px 0 24px 0;
            border: 1px solid rgba(255,255,255,0.2);
        }
        .kill-switch-section h2 {
            margin: 0 0 8px 0;
            font-size: 20px;
            letter-spacing: .3px;
        }
        .kill-switch-section p {
            margin: 0;
            opacity: .95;
        }
        .kill-switch-buttons {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            gap: 12px;
            margin-top: 14px;
        }

        .button-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
            gap: 14px;
            margin-top: 16px;
        }

        button {
            appearance: none;
            -webkit-appearance: none;
            padding: 14px 18px;
            border: none;
            border-radius: 12px;
            font-size: 15px;
            font-weight: 700;
            cursor: pointer;
            transition: transform .12s ease, box-shadow .2s ease, background .2s ease, filter .2s ease;
            color: #fff;
            box-shadow: 0 6px 14px rgba(2, 6, 23, .15);
        }
        button:hover {
            transform: translateY(-1px);
            filter: brightness(1.03);
        }
        button:active {
            transform: translateY(0);
            filter: brightness(.96);
        }
        button:focus-visible {
            outline: 3px solid #fff;
            outline-offset: 2px;
            box-shadow: 0 0 0 4px rgba(99,102,241,.35);
        }

        .delete-rounds { background: linear-gradient(135deg, #ef4444, #dc2626); }
        .delete-bets { background: linear-gradient(135deg, #fb923c, #f97316); }
        .delete-winners { background: linear-gradient(135deg, #f59e0b, #d97706); }
        .reset-totals { background: linear-gradient(135deg, #a78bfa, #8b5cf6); }
        .reset-deposits { background: linear-gradient(135deg, #60a5fa, #3b82f6); }
        .reset-balance { background: linear-gradient(135deg, #2dd4bf, #14b8a6); }
        .delete-all { background: linear-gradient(135deg, #dc2626, #991b1b); }
        .kill-switch-all { background: linear-gradient(135deg, #7f1d1d, #b91c1c); border: 2px solid rgba(255, 255, 255, 0.35); }
        .kill-switch-keep-users { background: linear-gradient(135deg, #b45309, #f59e0b); border: 2px solid rgba(255, 255, 255, 0.35); }

        .status {
            margin-top: 18px;
            padding: 12px 14px;
            border-radius: 10px;
            display: none;
            border: 1px solid rgba(100,116,139,0.2);
            background: var(--surface-2);
            color: var(--text);
        }
        .status.success { background: rgba(16,185,129,0.12); color: #065f46; border-color: rgba(16,185,129,0.35); }
        .status.error { background: rgba(239,68,68,0.12); color: #7f1d1d; border-color: rgba(239,68,68,0.35); }

        .loading {
            display: inline-block;
            width: 20px;
            height: 20px;
            border: 3px solid rgba(148,163,184,0.3);
            border-top: 3px solid var(--info);
            border-radius: 50%;
            animation: spin 1s linear infinite;
            margin-right: 8px;
        }
        @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
        }

        .section {
            background: var(--surface-2);
            border: 1px solid rgba(100,116,139,0.15);
            border-radius: 14px;
            padding: 16px;
            margin-top: 24px;
        }
        .section h2 {
            margin: 0 0 14px 0;
            text-align: center;
        }

        .stats-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
            gap: 12px;
        }
        .stat-card {
            background: var(--surface);
            border: 1px solid rgba(100,116,139,0.15);
            border-radius: 12px;
            padding: 14px;
            text-align: center;
            box-shadow: 0 4px 10px rgba(2,6,23,0.05);
        }
        .stat-emoji { font-size: 22px; margin-bottom: 6px; }
        .stat-name { font-size: 12px; color: var(--muted); margin-bottom: 4px; }
        .stat-value { font-size: 18px; font-weight: 800; }

        .toolbar {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            margin-top: 14px;
        }
        .btn-secondary { background: linear-gradient(135deg, #94a3b8, #475569); }
    </style>
</head>
<body>
    <div class="container">
        <header class="page-header">
            <div>
                <h1>🎰 ระบบจัดการฐานข้อมูล Pokdeng</h1>
                <p class="subtle">เครื่องมือสำหรับล้าง/รีเซ็ตข้อมูลอย่างปลอดภัย</p>
            </div>
            <div class="toolbar">
                <button class="btn-secondary" onclick="loadDatabaseStats()">🔄 รีเฟรชข้อมูล</button>
            </div>
        </header>

        <div class="warning" role="alert">
            <strong>⚠️ คำเตือน:</strong> การดำเนินการเหล่านี้จะลบข้อมูลจากฐานข้อมูลอย่างถาวร กรุณาใช้ความระมัดระวัง
        </div>

        <!-- Kill Switch Section -->
        <div class="kill-switch-section">
            <h2>💥 KILL SWITCH - ล้างข้อมูลทั้งหมด</h2>
            <p>⚠️ การดำเนินการเหล่านี้จะลบข้อมูลจำนวนมากอย่างถาวร!</p>
            <div class="kill-switch-buttons">
                <button class="kill-switch-all" onclick="killSwitchAll()">
                    💀 ลบทุกอย่างทั้งหมด<br><small>ลบข้อมูลทุกตาราง รวมถึงผู้ใช้</small>
                </button>
                <button class="kill-switch-keep-users" onclick="killSwitchKeepUsers()">
                    🔥 ลบทั้งหมดยกเว้นผู้ใช้<br><small>เก็บข้อมูลผู้ใช้ไว้ ลบที่เหลือทั้งหมด</small>
                </button>
            </div>
        </div>

        <div class="button-grid">
            <button class="delete-rounds" onclick="deleteRounds()">
                🎯 ลบรอบเดิมพัน<br><small>ลบข้อมูลรอบเกมและรีเซ็ต</small>
            </button>
            
            <button class="delete-bets" onclick="deleteBets()">
                🎲 ลบประวัติเดิมพัน<br><small>ลบประวัติการเดิมพันทั้งหมด</small>
            </button>
            
            <button class="reset-totals" onclick="resetTotalBets()">
                💰 รีเซ็ตยอดเดิมพันรวม<br><small>รีเซ็ตยอด totalBet เป็น 0</small>
            </button>
            
            <button class="reset-deposits" onclick="resetTotalDeposits()">
                💳 รีเซ็ตยอดฝาก<br><small>รีเซ็ตยอด totalDeposit เป็น 0</small>
            </button>
            
            <button class="reset-balance" onclick="resetBalance()">
                💰 รีเซ็ตยอดเงินสมาชิก<br><small>รีเซ็ตยอดเงิน balance เป็น 0</small>
            </button>
            
            <button class="delete-all" onclick="deleteTransactions()">
                📊 ลบประวัติธุรกรรม<br><small>ลบข้อมูล TransactionHistory และ Summary</small>
            </button>
        </div>

        <div id="status" class="status" role="status" aria-live="polite"></div>
        
        <!-- ส่วนแสดงข้อมูลฐานข้อมูล -->
        <div class="section">
            <h2>📊 ข้อมูลในฐานข้อมูล</h2>
            <div id="database-stats" class="stats-grid">
                <div class="stat-card" style="display:flex; align-items:center; justify-content:center; gap:8px;">
                    <div class="loading"></div>
                    <span>กำลังโหลด...</span>
                </div>
            </div>
            <div class="toolbar">
                <button class="btn-secondary" onclick="loadDatabaseStats()">🔄 รีเฟรชข้อมูล</button>
            </div>
        </div>
    </div>

    <script>
        // กำหนด base URL สำหรับ API calls
        const BASE_URL = window.location.origin + '/cleanup';
        
        // ฟังก์ชันสุ่มรหัส 6 หลัก
        function generateVerificationCode() {
            return Math.floor(100000 + Math.random() * 900000).toString();
        }
        
        // ฟังก์ชันยืนยันรหัสก่อนดำเนินการ
        async function verifyCode(title, warningMessage) {
            const verificationCode = generateVerificationCode();
            
            const result = await Swal.fire({
                title: title,
                html: warningMessage + 
                      '<div style="margin: 20px 0; padding: 15px; background: #fff3cd; border: 2px solid #ffc107; border-radius: 8px;">' +
                      '<div style="font-size: 14px; color: #856404; margin-bottom: 10px;">🔐 กรุณากรอกรหัสยืนยันด้านล่าง:</div>' +
                      '<div style="font-size: 32px; font-weight: bold; color: #e74c3c; letter-spacing: 5px; font-family: monospace;">' + verificationCode + '</div>' +
                      '</div>',
                icon: 'warning',
                input: 'text',
                inputPlaceholder: 'กรอกรหัส 6 หลัก',
                inputAttributes: {
                    maxlength: 6,
                    style: 'font-size: 24px; text-align: center; letter-spacing: 5px; font-family: monospace;'
                },
                showCancelButton: true,
                confirmButtonColor: '#e74c3c',
                cancelButtonColor: '#6c757d',
                confirmButtonText: 'ยืนยัน',
                cancelButtonText: 'ยกเลิก',
                inputValidator: (value) => {
                    if (!value) {
                        return 'กรุณากรอกรหัสยืนยัน';
                    }
                    if (value !== verificationCode) {
                        return 'รหัสไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง';
                    }
                }
            });
            
            return result.isConfirmed;
        }
        
        // ฟังก์ชันสำหรับเรียก API
        async function callAPI(method, endpoint) {
            try {
                showLoading();
                console.log('Calling API: ' + method + ' ' + BASE_URL + endpoint);
                
                const response = await axios({
                    method: method,
                    url: BASE_URL + endpoint,
                    timeout: 30000,
                    headers: {
                        'Content-Type': 'application/json',
                    }
                });
                
                console.log('API Response:', response.data);
                showSuccess(response.data.message || 'การดำเนินการสำเร็จ');
                return response.data;
                
            } catch (error) {
                console.error('API Error:', error);
                let errorMessage = 'เกิดข้อผิดพลาดในการดำเนินการ';
                
                if (error.code === 'ECONNABORTED') {
                    errorMessage = 'การเชื่อมต่อหมดเวลา กรุณาลองใหม่อีกครั้ง';
                } else if (error.response) {
                    errorMessage = error.response.data?.error || 'API Error: ' + error.response.status;
                } else if (error.message) {
                    errorMessage = error.message;
                }
                
                showError(errorMessage);
                throw error;
            }
        }

        // ฟังก์ชันแสดงสถานะ
        function showLoading() {
            const status = document.getElementById('status');
            status.innerHTML = '<div class="loading"></div> กำลังดำเนินการ...';
            status.className = 'status';
            status.style.display = 'block';
        }

        function showSuccess(message) {
            const status = document.getElementById('status');
            status.innerHTML = '✅ ' + message;
            status.className = 'status success';
            status.style.display = 'block';
            setTimeout(() => status.style.display = 'none', 5000);
        }

        function showError(message) {
            const status = document.getElementById('status');
            status.innerHTML = '❌ ' + message;
            status.className = 'status error';
            status.style.display = 'block';
            setTimeout(() => status.style.display = 'none', 8000);
        }

        // Kill Switch Functions
        async function killSwitchAll() {
            const warningMessage = '<div style="color: red; font-weight: bold;">⚠️ ระวัง! การดำเนินการนี้จะ:</div>' +
                      '<ul style="text-align: left; margin: 10px 0;">' +
                      '<li>ลบข้อมูลผู้ใช้ทั้งหมด (Users)</li>' +
                      '<li>ลบประวัติธุรกรรมทั้งหมด</li>' +
                      '<li>ลบข้อมูลเกมทั้งหมด</li>' +
                      '<li>ลบข้อมูลทุกอย่างในระบบ</li>' +
                      '</ul>' +
                      '<div style="color: red; font-weight: bold;">การดำเนินการนี้ไม่สามารถยกเลิกได้!</div>';
            
            const confirmed = await verifyCode('💀 ยืนยันการลบทุกอย่างทั้งหมด', warningMessage);

            if (confirmed) {
                try {
                    await callAPI('DELETE', '/kill-switch/all');
                    loadDatabaseStats();
                } catch (error) {
                    // Error already handled in callAPI
                }
            }
        }

        async function killSwitchKeepUsers() {
            const warningMessage = '<div style="color: orange; font-weight: bold;">⚠️ การดำเนินการนี้จะ:</div>' +
                      '<ul style="text-align: left; margin: 10px 0;">' +
                      '<li style="color: green;">✅ เก็บข้อมูลผู้ใช้ (Users) ไว้</li>' +
                      '<li>ลบประวัติธุรกรรมทั้งหมด</li>' +
                      '<li>ลบข้อมูลเกมทั้งหมด</li>' +
                      '<li>ลบข้อมูลระบบอื่นๆ ทั้งหมด</li>' +
                      '<li style="color: blue;">🔄 รีเซ็ตยอดเงินผู้ใช้เป็น 0</li>' +
                      '</ul>' +
                      '<div style="color: orange; font-weight: bold;">การดำเนินการนี้ไม่สามารถยกเลิกได้!</div>';
            
            const confirmed = await verifyCode('🔥 ยืนยันการลบทั้งหมดยกเว้นผู้ใช้', warningMessage);

            if (confirmed) {
                try {
                    await callAPI('DELETE', '/kill-switch/keep-users');
                    loadDatabaseStats();
                } catch (error) {
                    // Error already handled in callAPI
                }
            }
        }

        async function deleteRounds() {
            const warningMessage = '<div>การดำเนินการนี้จะลบข้อมูลรอบเกมและรีเซ็ตเป็นรอบ 1</div>' +
                      '<div style="color: #666; margin-top: 10px; font-size: 14px;">(ประวัติการเดิมพันจะยังคงอยู่)</div>';
            
            const confirmed = await verifyCode('🎯 ยืนยันการลบรอบเดิมพัน', warningMessage);

            if (confirmed) {
                try {
                    await callAPI('DELETE', '/rounds');
                    loadDatabaseStats();
                } catch (error) {
                    // Error already handled in callAPI
                }
            }
        }

        async function deleteBets() {
            const warningMessage = '<div>การดำเนินการนี้จะลบประวัติการเดิมพันทั้งหมด</div>';
            
            const confirmed = await verifyCode('🎲 ยืนยันการลบประวัติเดิมพัน', warningMessage);

            if (confirmed) {
                try {
                    await callAPI('DELETE', '/bets');
                    loadDatabaseStats();
                } catch (error) {
                    // Error already handled in callAPI
                }
            }
        }

        async function resetTotalBets() {
            const warningMessage = '<div>การดำเนินการนี้จะรีเซ็ตยอด totalBet ของผู้ใช้ทุกคนเป็น 0</div>';
            
            const confirmed = await verifyCode('💰 ยืนยันการรีเซ็ตยอดเดิมพันรวม', warningMessage);

            if (confirmed) {
                try {
                    await callAPI('DELETE', '/totalBet');
                    loadDatabaseStats();
                } catch (error) {
                    // Error already handled in callAPI
                }
            }
        }

        async function resetTotalDeposits() {
            const warningMessage = '<div>การดำเนินการนี้จะรีเซ็ตยอด totalDeposit ของผู้ใช้ทุกคนเป็น 0</div>';
            
            const confirmed = await verifyCode('💳 ยืนยันการรีเซ็ตยอดฝาก', warningMessage);

            if (confirmed) {
                try {
                    await callAPI('DELETE', '/totalDeposit');
                    loadDatabaseStats();
                } catch (error) {
                    // Error already handled in callAPI
                }
            }
        }

        async function resetBalance() {
            const warningMessage = '<div>การดำเนินการนี้จะรีเซ็ตยอดเงิน (balance) ของสมาชิกทุกคนเป็น 0</div>';
            
            const confirmed = await verifyCode('💰 ยืนยันการรีเซ็ตยอดเงินสมาชิก', warningMessage);

            if (confirmed) {
                try {
                    await callAPI('DELETE', '/balance');
                    loadDatabaseStats();
                } catch (error) {
                    // Error already handled in callAPI
                }
            }
        }

        async function deleteTransactions() {
            const warningMessage = '<div>การดำเนินการนี้จะลบข้อมูล TransactionHistory และ Summary ทั้งหมด</div>';
            
            const confirmed = await verifyCode('📊 ยืนยันการลบประวัติธุรกรรม', warningMessage);

            if (confirmed) {
                try {
                    await callAPI('DELETE', '/transactions');
                    loadDatabaseStats();
                } catch (error) {
                    // Error already handled in callAPI
                }
            }
        }

        // ฟังก์ชันโหลดข้อมูลสถิติฐานข้อมูล
        async function loadDatabaseStats() {
            try {
                const response = await axios.get(BASE_URL + '/stats');
                const stats = response.data.stats;
                
                let html = '';
                for (const [table, count] of Object.entries(stats)) {
                    const emoji = getTableEmoji(table);
                    html += '<div class="stat-card">' +
                            '<div class="stat-emoji">' + emoji + '</div>' +
                            '<div class="stat-name">' + table + '</div>' +
                            '<div class="stat-value">' + count.toLocaleString() + '</div>' +
                            '</div>';
                }
                
                document.getElementById('database-stats').innerHTML = html;
                
            } catch (error) {
                console.error('Error loading database stats:', error);
                document.getElementById('database-stats').innerHTML = 
                    '<div class="stat-card" style="color:#ef4444;">' +
                        '❌ ไม่สามารถโหลดข้อมูลได้' +
                    '</div>';
            }
        }

        function getTableEmoji(tableName) {
            const emojiMap = {
                'Users': '👥',
                'Slip': '🎫',
                'Bet': '🎲',
                'Bets': '🎯',
                'Rounds': '🔄',
                'Summary': '📊',
                'TransactionHistory': '💳',
                'Log': '📝',
                'Admins': '👨‍💼',
                'LineTokens': '📱',
                'CodeUsageHistory': '📋',
                'promo_codes': '🎁',
                'code_usage_history': '📈',
                'CodeUsage': '💎',
                'RedeemCodes_new': '🆕',
                'RedeemCodes': '🎟️',
                'PromoCodes_new': '🎪',
                'PromoCodes': '🎫',
                'redeem_codes': '🎖️'
            };
            return emojiMap[tableName] || '📊';
        }

        // โหลดข้อมูลทันทีเมื่อหน้าโหลดเสร็จ
        document.addEventListener('DOMContentLoaded', function() {
            loadDatabaseStats();
        });
    </script>
</body>
</html>
`;

// Routes - รองรับทั้ง direct access และ reverse proxy
app.get('/', (req, res) => {
    res.send(cleanupHTML);
});

app.get('/cleanup', (req, res) => {
    res.send(cleanupHTML);
});

// API สำหรับดึงสถิติฐานข้อมูล
app.get('/stats', async (req, res) => {
    console.log('📊 Request for database statistics');
    
    try {
        const stats = await getDatabaseStats();
        
        res.json({ 
            success: true, 
            message: 'ดึงข้อมูลสถิติสำเร็จ',
            stats 
        });
        
    } catch (error) {
        console.error('Error getting database stats:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถดึงข้อมูลสถิติได้: ' + error.message 
        });
    }
});

app.get('/cleanup/stats', async (req, res) => {
    console.log('📊 Request for database statistics (via /cleanup/stats)');
    
    try {
        const stats = await getDatabaseStats();
        
        res.json({ 
            success: true, 
            message: 'ดึงข้อมูลสถิติสำเร็จ',
            stats 
        });
        
    } catch (error) {
        console.error('Error getting database stats:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถดึงข้อมูลสถิติได้: ' + error.message 
        });
    }
});

// Health check
app.get('/test', (req, res) => {
    res.json({ status: 'OK', message: 'Database cleanup service is running', timestamp: getThaiISOString() });
});

// === KILL SWITCH ENDPOINTS ===

// Kill Switch: ลบทุกอย่างทั้งหมด (รวมผู้ใช้)
app.delete('/kill-switch/all', async (req, res) => {
    console.log('💀 KILL SWITCH: Delete EVERYTHING including users');
    
    try {
        let totalDeleted = 0;
        const results = {};
        
        // ตารางทั้งหมดที่จะลบ (รวม Users)
        const allTables = [
            'Users', 'Slip', 'Bet', 'Bets', 'Rounds', 'Summary', 
            'TransactionHistory', 'Log', 'Admins', 'LineTokens',
            'CodeUsageHistory', 'promo_codes', 'code_usage_history', 
            'CodeUsage', 'RedeemCodes_new', 'RedeemCodes', 
            'PromoCodes_new', 'PromoCodes', 'redeem_codes'
        ];
        
        for (const table of allTables) {
            if (await tableExists(table)) {
                const count = await deleteFromTable(table);
                results[table] = count;
                totalDeleted += count;
                console.log(`KILL SWITCH: Cleared ${count} records from ${table}`);
            }
        }
        
        // รีเซ็ต auto increment sequences
        await deleteFromTable('sqlite_sequence');
        console.log('KILL SWITCH: Reset all auto increment sequences');
        
        res.json({ 
            success: true, 
            message: `💀 KILL SWITCH สำเร็จ! ลบข้อมูลทั้งหมด ${totalDeleted.toLocaleString()} รายการ`,
            deletedCount: totalDeleted,
            details: results
        });
        
    } catch (error) {
        console.error('KILL SWITCH Error (all):', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'KILL SWITCH ล้มเหลว: ' + error.message 
        });
    }
});

app.delete('/cleanup/kill-switch/all', async (req, res) => {
    console.log('💀 KILL SWITCH: Delete EVERYTHING including users (via /cleanup)');
    
    try {
        let totalDeleted = 0;
        const results = {};
        
        const allTables = [
            'Users', 'Slip', 'Bet', 'Bets', 'Rounds', 'Summary', 
            'TransactionHistory', 'Log', 'Admins', 'LineTokens',
            'CodeUsageHistory', 'promo_codes', 'code_usage_history', 
            'CodeUsage', 'RedeemCodes_new', 'RedeemCodes', 
            'PromoCodes_new', 'PromoCodes', 'redeem_codes'
        ];
        
        for (const table of allTables) {
            if (await tableExists(table)) {
                const count = await deleteFromTable(table);
                results[table] = count;
                totalDeleted += count;
                console.log(`KILL SWITCH: Cleared ${count} records from ${table}`);
            }
        }
        
        // รีเซ็ต auto increment sequences
        await deleteFromTable('sqlite_sequence');
        console.log('KILL SWITCH: Reset all auto increment sequences');
        
        res.json({ 
            success: true, 
            message: `💀 KILL SWITCH สำเร็จ! ลบข้อมูลทั้งหมด ${totalDeleted.toLocaleString()} รายการ`,
            deletedCount: totalDeleted,
            details: results
        });
        
    } catch (error) {
        console.error('KILL SWITCH Error (all):', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'KILL SWITCH ล้มเหลว: ' + error.message 
        });
    }
});

// Kill Switch: ลบทั้งหมดยกเว้นผู้ใช้ (แต่รีเซ็ตยอดเงิน)
app.delete('/kill-switch/keep-users', async (req, res) => {
    console.log('🔥 KILL SWITCH: Delete everything EXCEPT users (but reset user balances)');
    
    try {
        let totalDeleted = 0;
        let totalUpdated = 0;
        const results = {};
        
        // ลบตามลำดับ foreign key constraints (เก็บ Users ไว้)
        const tablesToDelete = [
            'ShiftRounds',      // ลบก่อนเพราะ ref ไปยัง Shifts และ Rounds
            'ShiftLogs',        // ลบก่อนเพราะ ref ไปยัง Shifts  
            'Shifts',           // ลบหลังจาก ShiftRounds และ ShiftLogs
            'code_usage_history', // ลบก่อนเพราะ ref ไปยัง Users
            'CodeUsage',        // ลบก่อนเพราะ ref ไปยัง Users
            'Tips',             // ลบก่อนเพราะ ref ไปยัง Users
            'FlowViolations',   // ลบก่อนเพราะ ref ไปยัง Users
            'RecoveryCodes',    // ลบก่อนเพราะ ref ไปยัง Users
            'AdminFlowState',   // ลบก่อนเพราะ ref ไปยัง Users
            'Summary',          // ลบก่อนเพราะอาจ ref ไปยัง round
            'Bet',              // ลบก่อนเพราะอาจ ref ไปยัง round
            'Bets',             // ลบก่อนเพราะอาจ ref ไปยัง round
            'Rounds',           // ลบหลังจากตารางที่ ref มา
            'Slip', 
            'TransactionHistory', 
            'Log', 
            'CodeUsageHistory', 
            'promo_codes', 
            'RedeemCodes_new', 
            'RedeemCodes', 
            'PromoCodes_new', 
            'PromoCodes', 
            'redeem_codes',
            'LineTokens',
            'Admins'
        ];
        
        // ลบข้อมูលจากตารางต่างๆ
        for (const table of tablesToDelete) {
            if (await tableExists(table)) {
                const count = await deleteFromTable(table);
                results[table] = count;
                totalDeleted += count;
                console.log(`KILL SWITCH (Keep Users): Cleared ${count} records from ${table}`);
            }
        }
        
        // รีเซ็ตรอบเกมเป็น 1
        if (await tableExists('Rounds')) {
            await deleteFromTable('Rounds');
            db.run("INSERT INTO Rounds (round_number) VALUES (1)", (err) => {
                if (err) console.error('Error inserting new round:', err.message);
                else console.log('KILL SWITCH: Reset to round 1');
            });
        }
        
        // รีเซ็ตยอดเงินผู้ใช้แต่เก็บข้อมูลผู้ใช้ไว้
        if (await tableExists('Users')) {
            // รีเซ็ตฟิลด์ที่เกี่ยวกับเงิน
            const fieldsToReset = [
                'balance', 'totalBet', 'totalDeposit', 'totalWithdraw', 
                'credit', 'winAmount', 'loseAmount'
            ];
            
            for (const field of fieldsToReset) {
                try {
                    const updatedCount = await updateTable('Users', `${field} = 0`, `${field} IS NOT NULL`);
                    totalUpdated = Math.max(totalUpdated, updatedCount);
                    console.log(`KILL SWITCH: Reset ${field} for ${updatedCount} users`);
                } catch (err) {
                    console.log(`Field ${field} might not exist, skipping...`);
                }
            }
        }
        
        // รีเซ็ต auto increment sequences ยกเว้น Users
        if (await tableExists('sqlite_sequence')) {
            await deleteFromTable('sqlite_sequence', 'name != "Users"');
            console.log('KILL SWITCH: Reset auto increment sequences (except Users)');
        }
        
        res.json({ 
            success: true, 
            message: `🔥 KILL SWITCH (เก็บผู้ใช้) สำเร็จ! ลบข้อมูล ${totalDeleted.toLocaleString()} รายการ รีเซ็ตยอดเงินผู้ใช้ ${totalUpdated} รายการ`,
            deletedCount: totalDeleted,
            updatedUsers: totalUpdated,
            details: results
        });
        
    } catch (error) {
        console.error('KILL SWITCH Error (keep users):', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'KILL SWITCH (เก็บผู้ใช้) ล้มเหลว: ' + error.message 
        });
    }
});

app.delete('/cleanup/kill-switch/keep-users', async (req, res) => {
    console.log('🔥 KILL SWITCH: Delete everything EXCEPT users (via /cleanup)');
    
    try {
        let totalDeleted = 0;
        let totalUpdated = 0;
        const results = {};
        
        const tablesToDelete = [
            'Slip', 'Bet', 'Bets', 'Summary', 'TransactionHistory', 
            'Log', 'CodeUsageHistory', 'promo_codes', 'code_usage_history', 
            'CodeUsage', 'RedeemCodes_new', 'RedeemCodes', 
            'PromoCodes_new', 'PromoCodes', 'redeem_codes'
        ];
        
        for (const table of tablesToDelete) {
            if (await tableExists(table)) {
                const count = await deleteFromTable(table);
                results[table] = count;
                totalDeleted += count;
                console.log(`KILL SWITCH (Keep Users): Cleared ${count} records from ${table}`);
            }
        }
        
        // รีเซ็ตรอบเกม
        if (await tableExists('Rounds')) {
            await deleteFromTable('Rounds');
            db.run("INSERT INTO Rounds (round_number) VALUES (1)", (err) => {
                if (err) console.error('Error inserting new round:', err.message);
                else console.log('KILL SWITCH: Reset to round 1');
            });
        }
        
        // รีเซ็ตยอดเงินผู้ใช้
        if (await tableExists('Users')) {
            const fieldsToReset = [
                'balance', 'totalBet', 'totalDeposit', 'totalWithdraw', 
                'credit', 'winAmount', 'loseAmount'
            ];
            
            for (const field of fieldsToReset) {
                try {
                    const updatedCount = await updateTable('Users', `${field} = 0`, `${field} IS NOT NULL`);
                    totalUpdated = Math.max(totalUpdated, updatedCount);
                    console.log(`KILL SWITCH: Reset ${field} for ${updatedCount} users`);
                } catch (err) {
                    console.log(`Field ${field} might not exist, skipping...`);
                }
            }
        }
        
        // รีเซ็ต auto increment sequences ยกเว้น Users
        if (await tableExists('sqlite_sequence')) {
            await deleteFromTable('sqlite_sequence', 'name != "Users"');
            console.log('KILL SWITCH: Reset auto increment sequences (except Users)');
        }
        
        res.json({ 
            success: true, 
            message: `🔥 KILL SWITCH (เก็บผู้ใช้) สำเร็จ! ลบข้อมูล ${totalDeleted.toLocaleString()} รายการ รีเซ็ตยอดเงินผู้ใช้ ${totalUpdated} รายการ`,
            deletedCount: totalDeleted,
            updatedUsers: totalUpdated,
            details: results
        });
        
    } catch (error) {
        console.error('KILL SWITCH Error (keep users):', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'KILL SWITCH (เก็บผู้ใช้) ล้มเหลว: ' + error.message 
        });
    }
});

// === INDIVIDUAL CLEANUP ENDPOINTS ===

// รีเซ็ตยอดเงินสมาชิก (balance)
app.delete('/balance', async (req, res) => {
    console.log('💰 Request to reset member balance');
    
    try {
        let updatedCount = 0;
        
        if (await tableExists('Users')) {
            updatedCount = await updateTable('Users', 'balance = 0', 'balance IS NOT NULL');
            console.log(`Reset balance for ${updatedCount} users`);
        }
        
        res.json({ 
            success: true, 
            message: `รีเซ็ตยอดเงินสมาชิกสำเร็จ อัปเดต ${updatedCount} รายการ`,
            updatedCount 
        });
        
    } catch (error) {
        console.error('Error resetting balance:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถรีเซ็ตยอดเงินสมาชิกได้: ' + error.message 
        });
    }
});

app.delete('/cleanup/balance', async (req, res) => {
    console.log('💰 Request to reset member balance (via /cleanup/balance)');
    
    try {
        let updatedCount = 0;
        
        if (await tableExists('Users')) {
            updatedCount = await updateTable('Users', 'balance = 0', 'balance IS NOT NULL');
            console.log(`Reset balance for ${updatedCount} users`);
        }
        
        res.json({ 
            success: true, 
            message: `รีเซ็ตยอดเงินสมาชิกสำเร็จ อัปเดต ${updatedCount} รายการ`,
            updatedCount 
        });
        
    } catch (error) {
        console.error('Error resetting balance:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถรีเซ็ตยอดเงินสมาชิกได้: ' + error.message 
        });
    }
});

// ลบรอบเดิมพัน - ลบเฉพาะรอบ เก็บประวัติการเล่นไว้
app.delete('/rounds', async (req, res) => {
    console.log('🎯 Request to delete betting rounds (KEEP betting history)');
    
    try {
        let totalDeleted = 0;
        
        // ลบเฉพาะข้อมูลรอบ ไม่ลบประวัติการเล่น (Bets, Bet)
        console.log('Step 1: Deleting ShiftRounds...');
        if (await tableExists('ShiftRounds')) {
            const shiftRoundsDeleted = await deleteFromTable('ShiftRounds');
            console.log(`✅ Deleted ${shiftRoundsDeleted} records from ShiftRounds`);
            totalDeleted += shiftRoundsDeleted;
        }
        
        console.log('Step 2: Deleting Summary...');
        if (await tableExists('Summary')) {
            const summaryDeleted = await deleteFromTable('Summary');
            console.log(`✅ Deleted ${summaryDeleted} records from Summary`);
            totalDeleted += summaryDeleted;
        }
        
        console.log('Step 3: Deleting Rounds...');
        if (await tableExists('Rounds')) {
            const roundsDeleted = await deleteFromTable('Rounds');
            console.log(`✅ Deleted ${roundsDeleted} records from Rounds`);
            totalDeleted += roundsDeleted;
        }
        
        console.log('✅ Betting history (Bets, Bet) preserved!');
        
        // เพิ่มรอบใหม่เป็น 1
        await new Promise((resolve, reject) => {
            db.run("INSERT INTO Rounds (round, createdAt, status) VALUES (1, ?, 'open')", [getThaiISOString()], (err) => {
                if (err) {
                    console.error('Error inserting new round:', err.message);
                    reject(err);
                } else {
                    console.log('✅ Reset to round 1');
                    resolve();
                }
            });
        });
        
        res.json({ 
            success: true, 
            message: `ลบรอบเดิมพันสำเร็จ ลบข้อมูล ${totalDeleted} รายการ และรีเซ็ตรอบเป็น 1 (เก็บประวัติการเล่นไว้)`,
            deletedCount: totalDeleted 
        });
        
    } catch (error) {
        console.error('Error deleting rounds:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถลบรอบเดิมพันได้: ' + error.message 
        });
    }
});

app.delete('/cleanup/rounds', async (req, res) => {
    console.log('🎯 Request to delete betting rounds (via /cleanup/rounds) - KEEP betting history');
    
    try {
        let totalDeleted = 0;
        
        // ลบเฉพาะข้อมูลรอบ ไม่ลบประวัติการเล่น (Bets, Bet)
        console.log('Step 1: Deleting ShiftRounds...');
        if (await tableExists('ShiftRounds')) {
            const shiftRoundsDeleted = await deleteFromTable('ShiftRounds');
            console.log(`✅ Deleted ${shiftRoundsDeleted} records from ShiftRounds`);
            totalDeleted += shiftRoundsDeleted;
        }
        
        console.log('Step 2: Deleting Summary...');
        if (await tableExists('Summary')) {
            const summaryDeleted = await deleteFromTable('Summary');
            console.log(`✅ Deleted ${summaryDeleted} records from Summary`);
            totalDeleted += summaryDeleted;
        }
        
        console.log('Step 3: Deleting Rounds...');
        if (await tableExists('Rounds')) {
            const roundsDeleted = await deleteFromTable('Rounds');
            console.log(`✅ Deleted ${roundsDeleted} records from Rounds`);
            totalDeleted += roundsDeleted;
        }
        
        console.log('✅ Betting history (Bets, Bet) preserved!');
        
        // เพิ่มรอบใหม่เป็น 1
        await new Promise((resolve, reject) => {
            db.run("INSERT INTO Rounds (round, createdAt, status) VALUES (1, ?, 'open')", [getThaiISOString()], (err) => {
                if (err) {
                    console.error('Error inserting new round:', err.message);
                    reject(err);
                } else {
                    console.log('✅ Reset to round 1');
                    resolve();
                }
            });
        });
        
        res.json({ 
            success: true, 
            message: `ลบรอบเดิมพันสำเร็จ ลบข้อมูล ${totalDeleted} รายการ และรีเซ็ตรอบเป็น 1 (เก็บประวัติการเล่นไว้)`,
            deletedCount: totalDeleted 
        });
        
    } catch (error) {
        console.error('Error deleting rounds:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถลบรอบเดิมพันได้: ' + error.message 
        });
    }
});

// ลบประวัติเดิมพัน
app.delete('/bets', async (req, res) => {
    console.log('🎲 Request to delete betting history');
    
    try {
        let deletedCount = 0;
        
        const betTables = ['Bet', 'Bets'];
        
        for (const table of betTables) {
            if (await tableExists(table)) {
                const count = await deleteFromTable(table);
                deletedCount += count;
                console.log(`Deleted ${count} records from ${table}`);
            }
        }
        
        res.json({ 
            success: true, 
            message: `ลบประวัติเดิมพันสำเร็จ ลบข้อมูล ${deletedCount} รายการ`,
            deletedCount 
        });
        
    } catch (error) {
        console.error('Error deleting bets:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถลบประวัติเดิมพันได้: ' + error.message 
        });
    }
});

app.delete('/cleanup/bets', async (req, res) => {
    console.log('🎲 Request to delete betting history (via /cleanup/bets)');
    
    try {
        let deletedCount = 0;
        
        const betTables = ['Bet', 'Bets'];
        
        for (const table of betTables) {
            if (await tableExists(table)) {
                const count = await deleteFromTable(table);
                deletedCount += count;
                console.log(`Deleted ${count} records from ${table}`);
            }
        }
        
        res.json({ 
            success: true, 
            message: `ลบประวัติเดิมพันสำเร็จ ลบข้อมูล ${deletedCount} รายการ`,
            deletedCount 
        });
        
    } catch (error) {
        console.error('Error deleting bets:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถลบประวัติเดิมพันได้: ' + error.message 
        });
    }
});

// รีเซ็ตยอดเดิมพันรวม (totalBet)
app.delete('/totalBet', async (req, res) => {
    console.log('💰 Request to reset total bets');
    
    try {
        let updatedCount = 0;
        
        if (await tableExists('Users')) {
            updatedCount = await updateTable('Users', 'totalBet = 0', 'totalBet IS NOT NULL');
            console.log(`Reset totalBet for ${updatedCount} users`);
        }
        
        res.json({ 
            success: true, 
            message: `รีเซ็ตยอดเดิมพันรวมสำเร็จ อัปเดต ${updatedCount} รายการ`,
            updatedCount 
        });
        
    } catch (error) {
        console.error('Error resetting total bets:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถรีเซ็ตยอดเดิมพันรวมได้: ' + error.message 
        });
    }
});

app.delete('/cleanup/totalBet', async (req, res) => {
    console.log('💰 Request to reset total bets (via /cleanup/totalBet)');
    
    try {
        let updatedCount = 0;
        
        if (await tableExists('Users')) {
            updatedCount = await updateTable('Users', 'totalBet = 0', 'totalBet IS NOT NULL');
            console.log(`Reset totalBet for ${updatedCount} users`);
        }
        
        res.json({ 
            success: true, 
            message: `รีเซ็ตยอดเดิมพันรวมสำเร็จ อัปเดต ${updatedCount} รายการ`,
            updatedCount 
        });
        
    } catch (error) {
        console.error('Error resetting total bets:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถรีเซ็ตยอดเดิมพันรวมได้: ' + error.message 
        });
    }
});

// รีเซ็ตยอดฝาก (totalDeposit)
app.delete('/totalDeposit', async (req, res) => {
    console.log('💳 Request to reset total deposits');
    
    try {
        let updatedCount = 0;
        
        if (await tableExists('Users')) {
            updatedCount = await updateTable('Users', 'totalDeposit = 0', 'totalDeposit IS NOT NULL');
            console.log(`Reset totalDeposit for ${updatedCount} users`);
        }
        
        res.json({ 
            success: true, 
            message: `รีเซ็ตยอดฝากสำเร็จ อัปเดต ${updatedCount} รายการ`,
            updatedCount 
        });
        
    } catch (error) {
        console.error('Error resetting total deposits:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถรีเซ็ตยอดฝากได้: ' + error.message 
        });
    }
});

app.delete('/cleanup/totalDeposit', async (req, res) => {
    console.log('💳 Request to reset total deposits (via /cleanup/totalDeposit)');
    
    try {
        let updatedCount = 0;
        
        if (await tableExists('Users')) {
            updatedCount = await updateTable('Users', 'totalDeposit = 0', 'totalDeposit IS NOT NULL');
            console.log(`Reset totalDeposit for ${updatedCount} users`);
        }
        
        res.json({ 
            success: true, 
            message: `รีเซ็ตยอดฝากสำเร็จ อัปเดต ${updatedCount} รายการ`,
            updatedCount 
        });
        
    } catch (error) {
        console.error('Error resetting total deposits:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถรีเซ็ตยอดฝากได้: ' + error.message 
        });
    }
});

// ลบประวัติธุรกรรม
app.delete('/transactions', async (req, res) => {
    console.log('📊 Request to delete transaction history');
    
    try {
        let deletedCount = 0;
        
        const transactionTables = ['TransactionHistory', 'Summary'];
        
        for (const table of transactionTables) {
            if (await tableExists(table)) {
                const count = await deleteFromTable(table);
                deletedCount += count;
                console.log(`Deleted ${count} records from ${table}`);
            }
        }
        
        res.json({ 
            success: true, 
            message: `ลบประวัติธุรกรรมสำเร็จ ลบข้อมูล ${deletedCount} รายการ`,
            deletedCount 
        });
        
    } catch (error) {
        console.error('Error deleting transactions:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถลบประวัติธุรกรรมได้: ' + error.message 
        });
    }
});

app.delete('/cleanup/transactions', async (req, res) => {
    console.log('📊 Request to delete transaction history (via /cleanup/transactions)');
    
    try {
        let deletedCount = 0;
        
        const transactionTables = ['TransactionHistory', 'Summary'];
        
        for (const table of transactionTables) {
            if (await tableExists(table)) {
                const count = await deleteFromTable(table);
                deletedCount += count;
                console.log(`Deleted ${count} records from ${table}`);
            }
        }
        
        res.json({ 
            success: true, 
            message: `ลบประวัติธุรกรรมสำเร็จ ลบข้อมูล ${deletedCount} รายการ`,
            deletedCount 
        });
        
    } catch (error) {
        console.error('Error deleting transactions:', error.message);
        res.status(500).json({ 
            success: false, 
            error: 'ไม่สามารถลบประวัติธุรกรรมได้: ' + error.message 
        });
    }
});

// Error handler
app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    res.status(500).json({ 
        success: false, 
        error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' 
    });
});

// 404 handler
app.use((req, res) => {
    console.log(`404 - Route not found: ${req.method} ${req.url}`);
    res.status(404).json({ 
        success: false, 
        error: `ไม่พบเส้นทาง: ${req.method} ${req.url}` 
    });
});

// Start server
app.listen(port, '0.0.0.0', () => {
    console.log(`🚀 Database cleanup service running on port ${port}`);
    console.log(`📊 Access cleanup interface at: http://localhost:${port}`);
    console.log(`🌐 Or via reverse proxy at: https://admin.sydear.space/cleanup/`);
    console.log(`💀 Kill Switch endpoints available`);
    console.log(`🔥 /kill-switch/all - Delete everything`);
    console.log(`🔥 /kill-switch/keep-users - Delete everything except users`);
});

// Graceful shutdown
process.on('SIGINT', () => {
    console.log('\n⏹️ Shutting down gracefully...');
    db.close((err) => {
        if (err) console.error('Error closing database:', err.message);
        else console.log('Database connection closed.');
        process.exit(0);
    });
});
