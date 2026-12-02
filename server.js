const express = require('express');
const crypto = require('crypto');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || 'admin123';
const SHAMCASH_WALLET = process.env.SHAMCASH_WALLET || 'SHAMCASH-000000';

const users = new Map();
const deposits = new Map();
const withdrawals = new Map();
const rounds = new Map();

function getOrCreateUser(userId) {
  const id = String(userId || '').trim();
  if (!id) return null;
  if (!users.has(id)) {
    users.set(id, {
      id,
      balance: 0,
      createdAt: new Date().toISOString()
    });
  }
  return users.get(id);
}

function generateCrashPoint() {
  const r = crypto.randomInt(1, 10000) / 10000;
  if (r < 0.04) return 1.00;
  const raw = 0.96 / (1 - r);
  const capped = Math.min(25.00, Math.max(1.01, raw));
  return Number(capped.toFixed(2));
}

function isAdmin(req) {
  const key = req.headers['x-admin-key'] || req.query.adminKey;
  return Boolean(key && key === ADMIN_KEY);
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'chickwin-shamcash',
    shamcashWallet: SHAMCASH_WALLET
  });
});

app.get('/api/wallet/:userId', (req, res) => {
  const user = getOrCreateUser(req.params.userId);
  if (!user) {
    return res.status(400).json({ error: 'معرف المستخدم مطلوب' });
  }
  return res.json({
    user: { id: user.id, balance: user.balance },
    shamcashWallet: SHAMCASH_WALLET
  });
});

app.post('/api/shamcash/deposit', (req, res) => {
  const { userId, amount, txRef, senderAccount } = req.body || {};
  const user = getOrCreateUser(userId);
  const numAmount = Number(amount);

  if (!user) {
    return res.status(400).json({ error: 'أدخل معرف المستخدم بشكل صحيح' });
  }
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    return res.status(400).json({ error: 'المبلغ يجب أن يكون أكبر من صفر' });
  }
  if (!txRef || String(txRef).trim().length < 3) {
    return res.status(400).json({ error: 'أدخل رقم عملية تحويل شام كاش' });
  }

  const depositId = 'DEP-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const record = {
    id: depositId,
    userId: user.id,
    amount: Number(numAmount.toFixed(2)),
    txRef: String(txRef).trim(),
    senderAccount: String(senderAccount || '').trim(),
    status: 'pending',
    createdAt: new Date().toISOString()
  };

  deposits.set(depositId, record);
  return res.status(201).json({
    message: 'تم إرسال طلب الإيداع عبر شام كاش بانتظار المراجعة',
    deposit: record
  });
});

app.post('/api/shamcash/withdraw', (req, res) => {
  const { userId, amount, shamcashAccount } = req.body || {};
  const user = getOrCreateUser(userId);
  const numAmount = Number(amount);

  if (!user) {
    return res.status(400).json({ error: 'أدخل معرف المستخدم بشكل صحيح' });
  }
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    return res.status(400).json({ error: 'مبلغ السحب غير صالح' });
  }
  if (!shamcashAccount || String(shamcashAccount).trim().length < 4) {
    return res.status(400).json({ error: 'أدخل رقم حساب شام كاش لاستلام السحب' });
  }
  if (user.balance < numAmount) {
    return res.status(400).json({ error: 'الرصيد غير كافٍ لإتمام السحب' });
  }

  user.balance = Number((user.balance - numAmount).toFixed(2));

  const withdrawId = 'WDR-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const record = {
    id: withdrawId,
    userId: user.id,
    amount: Number(numAmount.toFixed(2)),
    shamcashAccount: String(shamcashAccount).trim(),
    status: 'pending',
    createdAt: new Date().toISOString()
  };

  withdrawals.set(withdrawId, record);
  return res.status(201).json({
    message: 'تم تسجيل طلب السحب عبر شام كاش وهو قيد التنفيذ',
    withdrawal: record,
    balance: user.balance
  });
});

app.post('/api/game/start', (req, res) => {
  const { userId, betAmount } = req.body || {};
  const user = getOrCreateUser(userId);
  const bet = Number(betAmount);

  if (!user) {
    return res.status(400).json({ error: 'معرف المستخدم مطلوب' });
  }
  if (!Number.isFinite(bet) || bet <= 0) {
    return res.status(400).json({ error: 'قيمة الرهان غير صحيحة' });
  }
  if (user.balance < bet) {
    return res.status(400).json({ error: 'رصيدك لا يكفي لبدء الجولة' });
  }

  user.balance = Number((user.balance - bet).toFixed(2));

  const roundId = 'RND-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const crashAt = generateCrashPoint();

  const round = {
    id: roundId,
    userId: user.id,
    bet: Number(bet.toFixed(2)),
    crashAt,
    cashedOutAt: null,
    payout: 0,
    status: 'active',
    createdAt: new Date().toISOString()
  };

  rounds.set(roundId, round);
  return res.json({
    roundId: round.id,
    bet: round.bet,
    balance: user.balance
  });
});

app.post('/api/game/cashout', (req, res) => {
  const { roundId, multiplier } = req.body || {};
  const round = rounds.get(String(roundId || '').trim());
  const mult = Number(multiplier);

  if (!round) {
    return res.status(404).json({ error: 'الجولة غير موجودة' });
  }
  if (round.status !== 'active') {
    return res.status(400).json({ error: 'الجولة منتهية بالفعل' });
  }
  if (!Number.isFinite(mult) || mult < 1.01) {
    return res.status(400).json({ error: 'معامل السحب غير صحيح' });
  }

  const user = users.get(round.userId);

  if (mult >= round.crashAt) {
    round.status = 'crashed';
    round.payout = 0;
    return res.json({
      won: false,
      crashedAt: round.crashAt,
      payout: 0,
      balance: user ? user.balance : 0
    });
  }

  const payout = Number((round.bet * mult).toFixed(2));
  round.status = 'cashed_out';
  round.cashedOutAt = Number(mult.toFixed(2));
  round.payout = payout;

  if (user) {
    user.balance = Number((user.balance + payout).toFixed(2));
  }

  return res.json({
    won: true,
    cashedOutAt: round.cashedOutAt,
    crashAt: round.crashAt,
    payout,
    balance: user ? user.balance : 0
  });
});

app.get('/api/admin/requests', (req, res) => {
  if (!isAdmin(req)) {
    return res.status(401).json({ error: 'مفتاح الإدارة غير صحيح' });
  }
  return res.json({
    deposits: Array.from(deposits.values()),
    withdrawals: Array.from(withdrawals.values())
  });
});

app.post('/api/admin/deposits/:id/approve', (req, res) => {
  if (!isAdmin(req)) {
    return res.status(401).json({ error: 'مفتاح الإدارة غير صحيح' });
  }
  const dep = deposits.get(req.params.id);
  if (!dep) return res.status(404).json({ error: 'طلب الإيداع غير موجود' });
  if (dep.status !== 'pending') {
    return res.status(400).json({ error: 'تمت معالجة هذا الطلب مسبقاً' });
  }

  const user = getOrCreateUser(dep.userId);
  dep.status = 'approved';
  user.balance = Number((user.balance + dep.amount).toFixed(2));

  return res.json({
    message: 'تمت الموافقة على الإيداع وإضافة الرصيد',
    deposit: dep,
    balance: user.balance
  });
});

app.post('/api/admin/deposits/:id/reject', (req, res) => {
  if (!isAdmin(req)) {
    return res.status(401).json({ error: 'مفتاح الإدارة غير صحيح' });
  }
  const dep = deposits.get(req.params.id);
  if (!dep) return res.status(404).json({ error: 'طلب الإيداع غير موجود' });
  if (dep.status !== 'pending') {
    return res.status(400).json({ error: 'تمت معالجة هذا الطلب مسبقاً' });
  }

  dep.status = 'rejected';
  return res.json({ message: 'تم رفض طلب الإيداع', deposit: dep });
});

app.post('/api/admin/withdrawals/:id/complete', (req, res) => {
  if (!isAdmin(req)) {
    return res.status(401).json({ error: 'مفتاح الإدارة غير صحيح' });
  }
  const wdr = withdrawals.get(req.params.id);
  if (!wdr) return res.status(404).json({ error: 'طلب السحب غير موجود' });
  if (wdr.status !== 'pending') {
    return res.status(400).json({ error: 'تمت معالجة هذا الطلب مسبقاً' });
  }

  wdr.status = 'completed';
  return res.json({ message: 'تم تأكيد إرسال السحب عبر شام كاش', withdrawal: wdr });
});

app.post('/api/admin/withdrawals/:id/reject', (req, res) => {
  if (!isAdmin(req)) {
    return res.status(401).json({ error: 'مفتاح الإدارة غير صحيح' });
  }
  const wdr = withdrawals.get(req.params.id);
  if (!wdr) return res.status(404).json({ error: 'طلب السحب غير موجود' });
  if (wdr.status !== 'pending') {
    return res.status(400).json({ error: 'تمت معالجة هذا الطلب مسبقاً' });
  }

  const user = getOrCreateUser(wdr.userId);
  wdr.status = 'rejected';
  if (user) {
    user.balance = Number((user.balance + wdr.amount).toFixed(2));
  }

  return res.json({
    message: 'تم رفض السحب وإعادة المبلغ لرصيد المستخدم',
    withdrawal: wdr,
    balance: user ? user.balance : 0
  });
});

app.get('/', (req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>لعبة الدجاج - شام كاش</title>
  <style>
    body { font-family: Tahoma, Arial, sans-serif; background: #111827; color: #f9fafb; margin: 0; padding: 16px; }
    .box { max-width: 520px; margin: 0 auto 16px; background: #1f2937; border-radius: 12px; padding: 16px; }
    h1, h2 { margin-top: 0; color: #fbbf24; }
    input, button { width: 100%; box-sizing: border-box; padding: 10px; margin: 6px 0; border-radius: 8px; border: none; font-size: 15px; }
    input { background: #374151; color: #fff; }
    button { background: #10b981; color: #052e16; font-weight: bold; cursor: pointer; }
    button.warn { background: #f59e0b; color: #111827; }
    .mult { font-size: 36px; text-align: center; font-weight: bold; color: #34d399; margin: 12px 0; }
    .msg { background: #111827; padding: 10px; border-radius: 8px; min-height: 24px; white-space: pre-wrap; font-size: 13px; }
  </style>
</head>
<body>
  <div class="box">
    <h1>🐔 لعبة الدجاج — شام كاش</h1>
    <div>محفظة الاستقبال: <strong id="walletAddr">جاري التحميل...</strong></div>
    <input id="userId" placeholder="معرف اللاعب (مثلاً: player1)" value="player1" />
    <button onclick="loadWallet()">تحديث الرصيد</button>
    <div>الرصيد الحالي: <strong id="balance">0</strong></div>
  </div>

  <div class="box">
    <h2>🎮 الجولة</h2>
    <input id="betAmount" type="number" step="0.01" placeholder="قيمة الرهان" value="10" />
    <div class="mult" id="mult">1.00x</div>
    <button onclick="startRound()">بدء الجولة</button>
    <button class="warn" onclick="cashOut()">سحب الأرباح الآن</button>
  </div>

  <div class="box">
    <h2>💳 إيداع وسحب عبر شام كاش</h2>
    <input id="txAmount" type="number" step="0.01" placeholder="المبلغ" value="50" />
    <input id="txRef" placeholder="رقم عملية تحويل شام كاش (للإيداع)" />
    <input id="wdrAcc" placeholder="رقم حساب شام كاش (للسحب)" />
    <button onclick="requestDeposit()">إرسال طلب إيداع شام كاش</button>
    <button class="warn" onclick="requestWithdraw()">إرسال طلب سحب شام كاش</button>
  </div>

  <div class="box">
    <h2>📋 الحالة</h2>
    <div class="msg" id="log">جاهز...</div>
  </div>

  <script>
    let currentRoundId = null;
    let currentMult = 1.00;
    let timer = null;

    function logMsg(data) {
      document.getElementById('log').textContent =
        typeof data === 'string' ? data : JSON.stringify(data, null, 2);
    }

    async function loadWallet() {
      const uid = document.getElementById('userId').value.trim();
      const res = await fetch('/api/wallet/' + encodeURIComponent(uid));
      const data = await res.json();
      if (data.shamcashWallet) {
        document.getElementById('walletAddr').textContent = data.shamcashWallet;
      }
      if (data.user) {
        document.getElementById('balance').textContent = data.user.balance;
      }
      logMsg(data);
    }

    async function startRound() {
      clearInterval(timer);
      currentMult = 1.00;
      document.getElementById('mult').textContent = '1.00x';
      const userId = document.getElementById('userId').value.trim();
      const betAmount = Number(document.getElementById('betAmount').value);

      const res = await fetch('/api/game/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, betAmount })
      });
      const data = await res.json();
      if (!res.ok) return logMsg(data);

      currentRoundId = data.roundId;
      document.getElementById('balance').textContent = data.balance;
      logMsg('بدأت الجولة: ' + currentRoundId);

      timer = setInterval(() => {
        currentMult = Number((currentMult + 0.05).toFixed(2));
        document.getElementById('mult').textContent = currentMult.toFixed(2) + 'x';
      }, 150);
    }

    async function cashOut() {
      if (!currentRoundId) return logMsg('لا توجد جولة نشطة');
      clearInterval(timer);
      const res = await fetch('/api/game/cashout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roundId: currentRoundId, multiplier: currentMult })
      });
      const data = await res.json();
      if (typeof data.balance === 'number') {
        document.getElementById('balance').textContent = data.balance;
      }
      currentRoundId = null;
      logMsg(data);
    }

    async function requestDeposit() {
      const userId = document.getElementById('userId').value.trim();
      const amount = Number(document.getElementById('txAmount').value);
      const txRef = document.getElementById('txRef').value.trim();
      const res = await fetch('/api/shamcash/deposit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, amount, txRef })
      });
      const data = await res.json();
      logMsg(data);
    }

    async function requestWithdraw() {
      const userId = document.getElementById('userId').value.trim();
      const amount = Number(document.getElementById('txAmount').value);
      const shamcashAccount = document.getElementById('wdrAcc').value.trim();
      const res = await fetch('/api/shamcash/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, amount, shamcashAccount })
      });
      const data = await res.json();
      if (typeof data.balance === 'number') {
        document.getElementById('balance').textContent = data.balance;
      }
      logMsg(data);
    }

    loadWallet();
  </script>
</body>
</html>`);
});

app.listen(PORT, () => {
  console.log('Server running on port ' + PORT);
});
