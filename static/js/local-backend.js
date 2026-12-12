/**
 * Browser localStorage fallback backend for static deployments (e.g. Netlify / GitHub Pages)
 * where no Python FastAPI server is running.
 */

import { numberToIndianWords } from "/static/js/utils.js";

const KEYS = {
  users: "slv_local_users_v1",
  bills: "slv_local_bills_v1",
  parties: "slv_local_parties_v1",
  sessions: "slv_local_sessions_v1",
};

const TOKEN_TTL_MS = 72 * 60 * 60 * 1000;

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function nextId(items) {
  let maxId = 0;
  for (const it of items) {
    if (typeof it.id === "number" && it.id > maxId) maxId = it.id;
  }
  return maxId + 1;
}

function randomHex(bytes = 16) {
  if (window.crypto && window.crypto.getRandomValues) {
    const arr = new Uint8Array(bytes);
    window.crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
}

async function hashPassword(password, salt) {
  const input = `${salt}:${password}`;
  if (window.crypto && window.crypto.subtle && window.TextEncoder) {
    const data = new TextEncoder().encode(input);
    const digest = await window.crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Simple fallback for restricted contexts without SubtleCrypto
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function makeError(status, detail) {
  const err = new Error(detail);
  err.status = status;
  return err;
}

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  };
}

function requireUser(headers = {}) {
  const auth = headers["Authorization"] || headers["authorization"] || "";
  if (!auth.toLowerCase().startsWith("bearer ")) {
    throw makeError(401, "Authentication required.");
  }
  const token = auth.slice(7).trim();
  const sessions = readJson(KEYS.sessions, {});
  const sess = sessions[token];
  if (!sess || Date.now() > sess.expiresAt) {
    if (sess) {
      delete sessions[token];
      writeJson(KEYS.sessions, sessions);
    }
    throw makeError(401, "Invalid or expired session.");
  }
  const users = readJson(KEYS.users, []);
  const user = users.find((u) => u.id === sess.userId);
  if (!user) {
    throw makeError(401, "User not found.");
  }
  return {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    email: user.email || "",
    created_at: user.created_at,
  };
}

function normalizeBillPayload(body) {
  const reqFields = [
    ["consignment_no", "Consignment No"],
    ["consignment_date", "Date"],
    ["consigner_name", "Consigner Name"],
    ["consignee_name", "Consignee Name"],
  ];
  for (const [k, label] of reqFields) {
    if (!String(body[k] ?? "").trim()) {
      throw makeError(400, `${label} is required.`);
    }
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  let netAmount = 0;
  const cleanItems = rawItems.map((it, idx) => {
    const amt = Number(it.amount || 0);
    netAmount += amt;
    return {
      sl_no: String(it.sl_no || idx + 1).trim() || String(idx + 1),
      particulars: String(it.particulars || "").trim(),
      weight_kgs: String(it.weight_kgs || "").trim(),
      amount: Math.round(amt * 100) / 100,
    };
  });

  const pf = Math.round(Number(body.pf_charges || 0) * 100) / 100;
  const other = Math.round(Number(body.other_charges || 0) * 100) / 100;
  netAmount = Math.round(netAmount * 100) / 100;
  const grossAmount = Math.round((netAmount + pf + other) * 100) / 100;

  let words = String(body.amount_in_words || "").trim();
  if (!words) {
    words = numberToIndianWords(grossAmount);
  }

  return {
    ...body,
    items: cleanItems,
    net_amount: netAmount,
    pf_charges: pf,
    other_charges: other,
    gross_amount: grossAmount,
    amount_in_words: words,
  };
}

function upsertParty(userId, partyType, name, address, state, code, gstin, now) {
  const cleanName = String(name || "").trim();
  if (!cleanName) return;
  const parties = readJson(KEYS.parties, []);
  const existingIdx = parties.findIndex(
    (p) => p.user_id === userId && p.party_type === partyType && p.name === cleanName
  );
  const entry = {
    id: existingIdx >= 0 ? parties[existingIdx].id : nextId(parties),
    user_id: userId,
    party_type: partyType,
    name: cleanName,
    address: String(address || "").trim(),
    state: String(state || "").trim(),
    code: String(code || "").trim(),
    gstin: String(gstin || "").trim(),
    updated_at: now,
  };
  if (existingIdx >= 0) {
    parties[existingIdx] = entry;
  } else {
    parties.push(entry);
  }
  writeJson(KEYS.parties, parties);
}

export async function localApiFetch(url, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = options.headers || {};
  const parsed = new URL(url, window.location.origin);
  const path = parsed.pathname;
  const body = options.body ? JSON.parse(options.body) : {};

  // Auth: Register
  if (path === "/api/auth/register" && method === "POST") {
    const username = String(body.username || "").trim();
    const fullName = String(body.full_name || "").trim();
    const email = String(body.email || "").trim();
    const password = String(body.password || "");

    if (username.length < 3) throw makeError(400, "Username must be at least 3 characters.");
    if (username.includes(" ")) throw makeError(400, "Username cannot contain spaces.");
    if (fullName.length < 2) throw makeError(400, "Full name must be at least 2 characters.");
    if (password.length < 4) throw makeError(400, "Password must be at least 4 characters.");

    const users = readJson(KEYS.users, []);
    if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
      throw makeError(409, "Username is already taken. Please choose another.");
    }

    const salt = randomHex(12);
    const pwHash = await hashPassword(password, salt);
    const now = new Date().toISOString();
    const newUser = {
      id: nextId(users),
      username,
      full_name: fullName,
      email,
      salt,
      password_hash: pwHash,
      created_at: now,
    };
    users.push(newUser);
    writeJson(KEYS.users, users);

    return jsonResponse(
      {
        message: "Account created successfully. Please sign in.",
        user: {
          id: newUser.id,
          username: newUser.username,
          full_name: newUser.full_name,
          email: newUser.email,
          created_at: newUser.created_at,
        },
      },
      201
    );
  }

  // Auth: Login
  if (path === "/api/auth/login" && method === "POST") {
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    const users = readJson(KEYS.users, []);
    const user = users.find((u) => u.username.toLowerCase() === username.toLowerCase());
    if (!user) throw makeError(401, "Invalid username or password.");
    const pwHash = await hashPassword(password, user.salt);
    if (pwHash !== user.password_hash) throw makeError(401, "Invalid username or password.");

    const token = `local_${randomHex(24)}`;
    const sessions = readJson(KEYS.sessions, {});
    sessions[token] = { userId: user.id, expiresAt: Date.now() + TOKEN_TTL_MS };
    writeJson(KEYS.sessions, sessions);

    return jsonResponse({
      token,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        email: user.email || "",
        created_at: user.created_at,
      },
    });
  }

  // Protected routes
  const currentUser = requireUser(headers);

  if (path === "/api/auth/me" && method === "GET") {
    return jsonResponse({ user: currentUser });
  }

  if (path === "/api/bills/next-no" && method === "GET") {
    const bills = readJson(KEYS.bills, []).filter((b) => b.user_id === currentUser.id);
    let maxNum = 0;
    for (const b of bills) {
      const val = String(b.consignment_no || "").trim();
      if (/^\d+$/.test(val)) {
        maxNum = Math.max(maxNum, Number(val));
      }
    }
    return jsonResponse({ next_no: String(maxNum + 1) });
  }

  if (path === "/api/parties" && method === "GET") {
    const parties = readJson(KEYS.parties, [])
      .filter((p) => p.user_id === currentUser.id)
      .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    return jsonResponse({
      consigner: parties.filter((p) => p.party_type === "consigner"),
      consignee: parties.filter((p) => p.party_type === "consignee"),
    });
  }

  if (path === "/api/bills" && method === "GET") {
    const search = (parsed.searchParams.get("search") || "").trim().toLowerCase();
    let bills = readJson(KEYS.bills, []).filter((b) => b.user_id === currentUser.id);
    if (search) {
      bills = bills.filter((b) =>
        [
          b.consignment_no,
          b.consigner_name,
          b.consignee_name,
          b.ewb_no,
          b.delivery_source,
          b.consignment_date,
        ].some((field) => String(field || "").toLowerCase().includes(search))
      );
    }
    bills.sort((a, b) => b.id - a.id);

    let totalGross = 0;
    let totalWeight = 0;
    for (const b of bills) {
      totalGross += Number(b.gross_amount || 0);
      for (const it of b.items || []) {
        const raw = String(it.weight_kgs || "").replace(/[\s,]/g, "");
        const n = Number(raw);
        if (raw !== "" && Number.isFinite(n)) totalWeight += n;
      }
    }

    return jsonResponse({
      bills,
      summary: {
        total_bills: bills.length,
        total_gross: Math.round(totalGross * 100) / 100,
        total_weight: Math.round(totalWeight * 1000) / 1000,
      },
    });
  }

  if (path === "/api/bills" && method === "POST") {
    const normalized = normalizeBillPayload(body);
    const bills = readJson(KEYS.bills, []);
    const now = new Date().toISOString();
    const created = {
      ...normalized,
      id: nextId(bills),
      user_id: currentUser.id,
      created_at: now,
      updated_at: now,
    };
    bills.push(created);
    writeJson(KEYS.bills, bills);

    upsertParty(
      currentUser.id,
      "consigner",
      created.consigner_name,
      created.consigner_address,
      created.consigner_state,
      created.consigner_code,
      created.consigner_gstin,
      now
    );
    upsertParty(
      currentUser.id,
      "consignee",
      created.consignee_name,
      created.consignee_address,
      created.consignee_state,
      created.consignee_code,
      created.consignee_gstin,
      now
    );

    return jsonResponse({ bill: created }, 201);
  }

  const billMatch = path.match(/^\/api\/bills\/(\d+)$/);
  if (billMatch) {
    const billId = Number(billMatch[1]);
    const bills = readJson(KEYS.bills, []);
    const idx = bills.findIndex((b) => b.id === billId && b.user_id === currentUser.id);

    if (method === "GET") {
      if (idx < 0) throw makeError(404, "Bill not found.");
      return jsonResponse({ bill: bills[idx] });
    }

    if (method === "PUT") {
      if (idx < 0) throw makeError(404, "Bill not found.");
      const normalized = normalizeBillPayload(body);
      const now = new Date().toISOString();
      const updated = {
        ...bills[idx],
        ...normalized,
        id: billId,
        user_id: currentUser.id,
        updated_at: now,
      };
      bills[idx] = updated;
      writeJson(KEYS.bills, bills);

      upsertParty(
        currentUser.id,
        "consigner",
        updated.consigner_name,
        updated.consigner_address,
        updated.consigner_state,
        updated.consigner_code,
        updated.consigner_gstin,
        now
      );
      upsertParty(
        currentUser.id,
        "consignee",
        updated.consignee_name,
        updated.consignee_address,
        updated.consignee_state,
        updated.consignee_code,
        updated.consignee_gstin,
        now
      );

      return jsonResponse({ bill: updated });
    }

    if (method === "DELETE") {
      if (idx < 0) throw makeError(404, "Bill not found.");
      bills.splice(idx, 1);
      writeJson(KEYS.bills, bills);
      return jsonResponse({ message: "Bill deleted." });
    }
  }

  throw makeError(404, "Endpoint not found.");
}
