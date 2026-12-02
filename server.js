const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;

const SHAMCASH_WALLET = process.env.SHAMCASH_WALLET || 'SHAMCASH-000000';
const ADMIN_KEY = process.env.ADMIN_KEY || 'admin123';

app.use(express.json());

const users = {
  player1: { balance: 0, activeBet: null }
};

const transactions = [];
let crashChance = 0.25;

function getUser(username = 'player1') {
  const cleanName = String(username || 'player1').trim() || 'player1';
  if (!users[cleanName]) {
    users[cleanName] = { balance: 0, activeBet: null };
  }
  return { name: cleanName, data: users[cleanName] };
}

app.get('/api/wallet', (req, res) => {
  const { name, data } = getUser(req.query.user);
  res.json({
    wallet: SHAMCASH_WALLET,
    user: name,
    balance: Number(data.balance.toFixed(2)),
    activeBet: data.activeBet
  });
});

app.post('/api/topup', (req, res) => {
  const { user, amount } = req.body || {};
  const addAmount = Number(amount);
  if (!Number.isFinite(addAmount) || addAmount <= 0) {
    return res.status(400).json({ error: 'أدخل مبلغ شحن صحيح أكبر من صفر' });
  }
  const { name, data } = getUser(user);
  data.balance += addAmount;
  transactions.unshift({
    id: 'TOP-' + Date.now(),
    type: 'topup',
    user: name,
    amount: addAmount,
    status: 'approved',
    createdAt: new Date().toISOString()
  });
  res.json({
    ok: true,
    message: `تم شحن ${addAmount} بنجاح إلى ${name}`,
    balance: Number(data.balance.toFixed(2))
  });
});

app.post('/api/round/start', (req, res) => {
  const { user, bet } = req.body || {};
  const betAmount = Number(bet);
  if (!Number.isFinite(betAmount) || betAmount <= 0) {
    return res.status(400).json({ error: 'مبلغ الرهان غير صالح' });
  }
  const { name, data } = getUser(user);
  if (data.activeBet) {
    return res.status(400).json({ error: 'توجد جولة نشطة بالفعل، اسحب أرباحك أو أنهِ الجولة أولاً' });
  }
  if (data.balance < betAmount) {
    return res.status(400).json({ error: 'رصيدك لا يكفي لبدء الجولة' });
  }

  data.balance -= betAmount;
  const multiplier = Number((1 + Math.random() * 1.8).toFixed(2));
  const crashed = Math.random() < crashChance;

  if (crashed) {
    res.json({
      ok: true,
      crashed: true,
      multiplier: 1.0,
      message: 'انهارت الجولة! حاول مرة أخرى',
      balance: Number(data.balance.toFixed(2))
    });
    return;
  }

  data.activeBet = {
    amount: betAmount,
    multiplier
  };

  res.json({
    ok: true,
    crashed: false,
    user: name,
    multiplier,
    potentialWin: Number((betAmount * multiplier).toFixed(2)),
    balance: Number(data.balance.toFixed(2))
  });
});

app.post('/api/round/cashout', (req, res) => {
  const { user } = req.body || {};
  const { name, data } = getUser(user);
  if (!data.activeBet) {
    return res.status(400).json({ error: 'لا توجد جولة نشطة لسحب الأرباح منها' });
  }

  const payout = Number((data.activeBet.amount * data.activeBet.multiplier).toFixed(2));
  data.balance += payout;
  const mult = data.activeBet.multiplier;
  data.activeBet = null;

  res.json({
    ok: true,
    user: name,
    multiplier: mult,
    payout,
    message: `تم سحب أرباح ${payout} بمضاعف ${mult}x`,
    balance: Number(data.balance.toFixed(2))
  });
});

app.post('/api/deposit', (req, res) => {
  const { user, amount, txRef, autoApprove } = req.body || {};
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    return res.status(400).json({ error: 'أدخل مبلغ إيداع صحيح' });
  }
  if (!txRef || !String(txRef).trim()) {
    return res.status(400).json({ error: 'رقم عملية تحويل شام كاش مطلوب' });
  }

  const { name, data } = getUser(user);
  const approved = Boolean(autoApprove);
  if (approved) {
    data.balance += numAmount;
  }

  const record = {
    id: 'DEP-' + Date.now(),
    type: 'deposit',
    user: name,
    amount: numAmount,
    txRef: String(txRef).trim(),
    wallet: SHAMCASH_WALLET,
    status: approved ? 'approved' : 'pending',
    createdAt: new Date().toISOString()
  };
  transactions.unshift(record);

  res.json({
    ok: true,
    transaction: record,
    balance: Number(data.balance.toFixed(2))
  });
});

app.post('/api/withdraw', (req, res) => {
  const { user, amount, shamcashAccount } = req.body || {};
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    return res.status(400).json({ error: 'أدخل مبلغ سحب صحيح' });
  }
  if (!shamcashAccount || !String(shamcashAccount).trim()) {
    return res.status(400).json({ error: 'رقم حساب شام كاش للسحب مطلوب' });
  }

  const { name, data } = getUser(user);
  if (data.balance < numAmount) {
    return res.status(400).json({ error: 'الرصيد غير كافٍ لإتمام طلب السحب' });
  }

  data.balance -= numAmount;
  const record = {
    id: 'WDR-' + Date.now(),
    type: 'withdraw',
    user: name,
    amount: numAmount,
    shamcashAccount: String(shamcashAccount).trim(),
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  transactions.unshift(record);

  res.json({
    ok: true,
    transaction: record,
    balance: Number(data.balance.toFixed(2))
  });
});

app.get('/api/admin/overview', (req, res) => {
  const key = req.headers['x-admin-key'] || req.query.adminKey;
  if (key !== ADMIN_KEY) {
    return res.status(401).json({ error: 'مفتاح الإدارة غير صحيح' });
  }
  res.json({
    wallet: SHAMCASH_WALLET,
    crashChance,
    users,
    transactions
  });
});

app.post('/api/admin/action', (req, res) => {
  const key = req.headers['x-admin-key'] || req.body?.adminKey;
  if (key !== ADMIN_KEY) {
    return res.status(401).json({ error: 'مفتاح الإدارة غير صحيح' });
  }

  const { action, targetUser, amount, txId, newCrashChance } = req.body || {};

  if (action === 'setBalance') {
    const { name, data } = getUser(targetUser);
    const val = Number(amount);
    if (!Number.isFinite(val) || val < 0) {
      return res.status(400).json({ error: 'قيمة الرصيد غير صالحة' });
    }
    data.balance = val;
    return res.json({ ok: true, user: name, balance: data.balance });
  }

  if (action === 'setCrashChance') {
    const chance = Number(newCrashChance);
    if (!Number.isFinite(chance) || chance < 0.05 || chance > 0.9) {
      return res.status(400).json({ error: 'نسبة الانهيار يجب أن تكون بين 0.05 و 0.90' });
    }
    crashChance = chance;
    return res.json({ ok: true, crashChance });
  }

  if (action === 'approveTx' || action === 'rejectTx') {
    const tx = transactions.find((t) => t.id === txId);
    if (!tx) {
      return res.status(404).json({ error: 'الطلب غير موجود' });
    }
    if (tx.status !== 'pending') {
      return res.status(400).json({ error: 'تمت معالجة هذا الطلب مسبقاً' });
    }

    const { data } = getUser(tx.user);
    if (action === 'approveTx') {
      tx.status = 'approved';
      if (tx.type === 'deposit') {
        data.balance += tx.amount;
      }
    } else {
      tx.status = 'rejected';
      if (tx.type === 'withdraw') {
        data.balance += tx.amount;
      }
    }
    return res.json({ ok: true, transaction: tx, balance: data.balance });
  }

  return res.status(400).json({ error: 'إجراء غير معروف' });
});

app.get('/', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>لعبة الدجاج — شام كاش</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 16px; }
    .card { background: #1e293b; border-radius: 12px; padding: 16px; margin-bottom: 14px; }
    input, button { width: 100%; box-sizing: border-box; padding: 11px; margin-top: 8px; border-radius: 8px; border: 1px solid #334155; font-size: 15px; }
    input { background: #0f172a; color: #fff; }
    button { border: none; font-weight: bold; cursor: pointer; }
    .btn-green { background: #16a34a; color: #fff; }
    .btn-amber { background: #d97706; color: #fff; }
    .btn-blue { background: #2563eb; color: #fff; }
    .btn-red { background: #dc2626; color: #fff; }
    pre { background: #020617; color: #86efac; padding: 12px; border-radius: 8px; overflow-x: auto; direction: ltr; text-align: left; }
    .mult { font-size: 32px; font-weight: bold; text-align: center; color: #facc15; margin: 10px 0; }
  </style>
</head>
<body>
  <div class="card">
    <h2>🐔 لعبة الدجاج — شام كاش</h2>
    <div>محفظة الاستقبال: <strong id="wallet">${SHAMCASH_WALLET}</strong></div>
    <input id="username" value="player1" placeholder="اسم اللاعب" />
    <button class="btn-green" onclick="refreshWallet()">تحديث الرصيد</button>
    <button class="btn-blue" onclick="quickTopup(100)">شحن رصيد فوري (+100)</button>
    <div style="margin-top:10px;">الرصيد الحالي: <strong id="balance">0</strong></div>
  </div>

  <div class="card">
    <h3>🎮 الجولة</h3>
    <input id="bet" type="number" value="10" placeholder="مبلغ الرهان" />
    <div class="mult" id="mult">1.00x</div>
    <button class="btn-green" onclick="startRound()">بدء الجولة</button>
    <button class="btn-amber" onclick="cashoutRound()">سحب الأرباح الآن</button>
  </div>

  <div class="card">
    <h3>💳 إيداع وسحب عبر شام كاش</h3>
    <input id="txAmount" type="number" value="50" placeholder="المبلغ" />
    <input id="txRef" placeholder="رقم عملية تحويل شام كاش (للإيداع)" />
    <input id="withdrawAcc" placeholder="رقم حساب شام كاش (للسحب)" />
    <button class="btn-green" onclick="sendDeposit()">إرسال طلب إيداع شام كاش</button>
    <button class="btn-amber" onclick="sendWithdraw()">إرسال طلب سحب شام كاش</button>
  </div>

  <div class="card">
    <h3>🔐 لوحة تحكم المدير</h3>
    <input id="adminKey" type="password" placeholder="أدخل مفتاح الإدارة (ADMIN_KEY)" />
    <button class="btn-blue" onclick="loadAdmin()">دخول لوحة الإدارة وتحديث البيانات</button>
    <input id="targetUser" value="player1" placeholder="اسم اللاعب لتعديل رصيده" />
    <input id="newBalance" type="number" placeholder="الرصيد الجديد" />
    <button class="btn-green" onclick="setAdminBalance()">تحديث رصيد اللاعب</button>
    <div id="adminBox" style="margin-top:10px;"></div>
  </div>

  <div class="card">
    <h3>📋 الحالة</h3>
    <pre id="status">{}</pre>
  </div>

  <script>
    const u = () => document.getElementById('username').value || 'player1';
    const show = (data) => { document.getElementById('status').textContent = JSON.stringify(data, null, 2); };

    async function refreshWallet() {
      const res = await fetch('/api/wallet?user=' + encodeURIComponent(u()));
      const data = await res.json();
      document.getElementById('wallet').textContent = data.wallet;
      document.getElementById('balance').textContent = data.balance;
      show(data);
    }

    async function quickTopup(amount) {
      const res = await fetch('/api/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: u(), amount })
      });
      const data = await res.json();
      if (data.balance !== undefined) document.getElementById('balance').textContent = data.balance;
      show(data);
    }

    async function startRound() {
      const bet = Number(document.getElementById('bet').value);
      const res = await fetch('/api/round/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: u(), bet })
      });
      const data = await res.json();
      if (data.multiplier) document.getElementById('mult').textContent = data.multiplier.toFixed(2) + 'x';
      if (data.balance !== undefined) document.getElementById('balance').textContent = data.balance;
      show(data);
    }

    async function cashoutRound() {
      const res = await fetch('/api/round/cashout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: u() })
      });
      const data = await res.json();
      if (data.balance !== undefined) document.getElementById('balance').textContent = data.balance;
      show(data);
    }

    async function sendDeposit() {
      const amount = Number(document.getElementById('txAmount').value);
      const txRef = document.getElementById('txRef').value;
      const res = await fetch('/api/deposit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: u(), amount, txRef })
      });
      const data = await res.json();
      show(data);
    }

    async function sendWithdraw() {
      const amount = Number(document.getElementById('txAmount').value);
      const shamcashAccount = document.getElementById('withdrawAcc').value;
      const res = await fetch('/api/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: u(), amount, shamcashAccount })
      });
      const data = await res.json();
      if (data.balance !== undefined) document.getElementById('balance').textContent = data.balance;
      show(data);
    }

    async function loadAdmin() {
      const key = document.getElementById('adminKey').value;
      const res = await fetch('/api/admin/overview', { headers: { 'x-admin-key': key } });
      const data = await res.json();
      show(data);
      if (!data.transactions) return;
      const box = document.getElementById('adminBox');
      box.innerHTML = data.transactions.map(t => \`
        <div style="border-top:1px solid #334155;padding:8px 0;">
          <div>\${t.id} | \${t.type} | \${t.user} | \${t.amount} | <strong>\${t.status}</strong></div>
          \${t.status === 'pending' ? \`
            <button class="btn-green" onclick="adminTx('\${t.id}', 'approveTx')">قبول</button>
            <button class="btn-red" onclick="adminTx('\${t.id}', 'rejectTx')">رفض</button>
          \` : ''}
        </div>
      \`).join('');
    }

    async function adminTx(txId, action) {
      const key = document.getElementById('adminKey').value;
      const res = await fetch('/api/admin/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-key': key },
        body: JSON.stringify({ action, txId })
      });
      const data = await res.json();
      show(data);
      loadAdmin();
    }

    async function setAdminBalance() {
      const key = document.getElementById('adminKey').value;
      const targetUser = document.getElementById('targetUser').value;
      const amount = Number(document.getElementById('newBalance').value);
      const res = await fetch('/api/admin/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-key': key },
        body: JSON.stringify({ action: 'setBalance', targetUser, amount })
      });
      const data = await res.json();
      show(data);
      refreshWallet();
    }
const roadCanvas = document.createElement("canvas");
roadCanvas.id = "roadCanvas";
roadCanvas.width = 360;
roadCanvas.height = 170;
roadCanvas.style.cssText = "width:100%;max-width:420px;border-radius:12px;background:#1e293b;display:block;margin:12px auto;";

const cashoutBtn = document.createElement("button");
cashoutBtn.id = "cashoutBtn";
cashoutBtn.type = "button";
cashoutBtn.textContent = "سحب الأرباح الآن";
cashoutBtn.style.cssText = "display:block;margin:8px auto;padding:10px 18px;border-radius:8px;cursor:pointer;";

document.body.insertBefore(roadCanvas, document.body.firstChild);
document.body.insertBefore(cashoutBtn, roadCanvas.nextSibling);

const ctx = roadCanvas.getContext("2d");
let running = false;
let chickenX = 30;
let carX = roadCanvas.width + 40;
let multiplier = 1.0;

function startVisualRound() {
  running = true;
  chickenX = 30;
  carX = roadCanvas.width + 40;
  multiplier = 1.0;
  requestAnimationFrame(loop);
}

function drawScene() {
  ctx.clearRect(0, 0, roadCanvas.width, roadCanvas.height);

  ctx.fillStyle = "#334155";
  ctx.fillRect(0, 95, roadCanvas.width, 55);

  ctx.fillStyle = "#facc15";
  for (let x = 0; x < roadCanvas.width; x += 40) {
    ctx.fillRect(x, 120, 22, 4);
  }

  ctx.font = "28px sans-serif";
  ctx.fillText("🐔", chickenX, 118);
  ctx.fillText("🚗", carX, 118);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 16px sans-serif";
  ctx.fillText("x" + multiplier.toFixed(2), 14, 28);
}

function loop() {
  if (!running) return;

  chickenX += 0.9;
  carX -= 2.4;
  multiplier += 0.015;

  drawScene();

  if (carX <= chickenX + 24) {
    running = false;
    alert("اصطدمت السيارة بالجاجة! انتهت الجولة.");
    return;
  }

  if (chickenX >= roadCanvas.width - 45) {
    chickenX = roadCanvas.width - 45;
  }

  requestAnimationFrame(loop);
}

cashoutBtn.addEventListener("click", () => {
  if (!running) return;
  running = false;
  alert("تم سحب الأرباح على معامل x" + multiplier.toFixed(2));
});

drawScene();
startVisualRound();

    refreshWallet();
  </script>
</body>
</html>`);
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
