import { initAnimatedBackground } from "/static/js/bg-animation.js";
import { localApiFetch } from "/static/js/local-backend.js";
import {
  escapeHtml,
  formatIndianCurrency,
  fromIsoDate,
  lookupStateCode,
  numberToIndianWords,
  toIsoDate,
  todayFormatted,
} from "/static/js/utils.js";

const TOKEN_KEY = "slv_billing_token";

const state = {
  token: localStorage.getItem(TOKEN_KEY) || "",
  user: null,
  bills: [],
  parties: { consigner: [], consignee: [] },
  nextNo: "1",
  editingBillId: null,
  highlightBillId: null,
  viewingBill: null,
  deletingBillId: null,
  bgController: null,
  fxEnabled: true,
  localMode: null,
};

let backendDetectPromise = null;

async function detectBackendMode() {
  if (state.localMode !== null) return state.localMode;
  if (!backendDetectPromise) {
    backendDetectPromise = (async () => {
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        const ct = res.headers.get("content-type") || "";
        if (res.ok && ct.includes("application/json")) {
          const data = await res.json();
          if (data && data.status === "ok") {
            state.localMode = false;
            return false;
          }
        }
      } catch {
        // Static hosting (Netlify / GitHub Pages) or offline
      }
      state.localMode = true;
      return true;
    })();
  }
  return backendDetectPromise;
}

// ---------------------------------------------------------------------------
// DOM Helpers & Toast
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);

function showToast(message, type = "info") {
  const container = $("toast-container");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3600);
}

async function apiFetch(url, options = {}) {
  await detectBackendMode();
  const headers = { ...(options.headers || {}) };
  if (state.token) {
    headers["Authorization"] = `Bearer ${state.token}`;
  }
  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  if (state.localMode) {
    try {
      return await localApiFetch(url, { ...options, headers });
    } catch (err) {
      if (err.status === 401 && state.user) {
        handleLogout(false);
        showToast("Session expired. Please sign in again.", "error");
        throw new Error("Session expired");
      }
      throw err;
    }
  }

  const res = await fetch(url, { ...options, headers });
  if (res.status === 401 && state.user) {
    handleLogout(false);
    showToast("Session expired. Please sign in again.", "error");
    throw new Error("Session expired");
  }

  if (!res.ok) {
    let detail = "Request failed.";
    try {
      const errData = await res.json();
      if (Array.isArray(errData.detail)) {
        detail = errData.detail.map((d) => d.msg || d.loc?.join(".") || JSON.stringify(d)).join("; ");
      } else {
        detail = errData.detail || errData.message || detail;
      }
    } catch {
      detail = res.statusText || detail;
    }
    throw new Error(detail);
  }
  return res;
}

// ---------------------------------------------------------------------------
// Background FX Toggle
// ---------------------------------------------------------------------------

function syncFxButtons() {
  document.body.classList.toggle("fx-off", !state.fxEnabled);
  const authBtn = $("auth-fx-toggle");
  const appBtn = $("app-fx-toggle");
  if (authBtn) {
    authBtn.innerHTML = `<span class="fx-dot"></span> Animation: ${state.fxEnabled ? "On" : "Off"}`;
  }
  if (appBtn) {
    appBtn.innerHTML = `<span class="fx-dot"></span> ${state.fxEnabled ? "FX" : "FX Off"}`;
  }
}

function toggleFx() {
  state.fxEnabled = !state.fxEnabled;
  if (state.bgController) {
    state.bgController.setEnabled(state.fxEnabled);
  }
  syncFxButtons();
}

// ---------------------------------------------------------------------------
// Auth Portal (Sign In + Create Account)
// ---------------------------------------------------------------------------

function switchAuthTab(mode, alertMessage = "", alertType = "success") {
  const isLogin = mode === "login";
  $("tab-login").classList.toggle("active", isLogin);
  $("tab-signup").classList.toggle("active", !isLogin);
  $("tab-login").setAttribute("aria-selected", String(isLogin));
  $("tab-signup").setAttribute("aria-selected", String(!isLogin));

  $("login-form").classList.toggle("hidden", !isLogin);
  $("signup-form").classList.toggle("hidden", isLogin);

  const alertBox = $("auth-alert");
  if (alertMessage) {
    alertBox.textContent = alertMessage;
    alertBox.className = `alert ${alertType}`;
  } else {
    alertBox.className = "alert hidden";
    alertBox.textContent = "";
  }
}

async function handleRegister(e) {
  e.preventDefault();
  const fullName = $("signup-fullname").value.trim();
  const username = $("signup-username").value.trim();
  const email = $("signup-email").value.trim();
  const password = $("signup-password").value;
  const confirm = $("signup-confirm").value;

  if (password !== confirm) {
    switchAuthTab("signup", "Passwords do not match.", "error");
    return;
  }

  const btn = $("signup-submit");
  btn.disabled = true;
  btn.textContent = "Creating Account...";
  try {
    await apiFetch("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        username,
        full_name: fullName,
        email,
        password,
      }),
    });
    $("signup-form").reset();
    $("login-username").value = username;
    $("login-password").value = "";
    switchAuthTab(
      "login",
      `Account created for "${username}"! Sign in below or switch tabs to create another account.`,
      "success"
    );
    $("login-password").focus();
  } catch (err) {
    switchAuthTab("signup", err.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Create Account";
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const username = $("login-username").value.trim();
  const password = $("login-password").value;

  const btn = $("login-submit");
  btn.disabled = true;
  btn.textContent = "Signing In...";
  try {
    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem(TOKEN_KEY, data.token);
    $("login-form").reset();
    switchAuthTab("login");
    await enterWorkspace();
    showToast(`Welcome, ${data.user.full_name}!`, "success");
  } catch (err) {
    switchAuthTab("login", err.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Sign In to Dashboard";
  }
}

function handleLogout(notify = true) {
  state.token = "";
  state.user = null;
  state.bills = [];
  localStorage.removeItem(TOKEN_KEY);
  $("app-shell").classList.add("hidden");
  $("auth-portal").classList.remove("hidden");
  switchAuthTab("login");
  if (notify) showToast("Signed out cleanly.", "info");
}

// ---------------------------------------------------------------------------
// Workspace Navigation & Data Loading
// ---------------------------------------------------------------------------

async function enterWorkspace() {
  $("auth-portal").classList.add("hidden");
  $("app-shell").classList.remove("hidden");

  const fullName = state.user.full_name || state.user.username;
  $("user-fullname").textContent = fullName;
  $("user-handle").textContent = `@${state.user.username}`;
  $("user-avatar").textContent = fullName.charAt(0).toUpperCase();

  showDashboardView();
  await Promise.all([loadBills(), loadNextNo(), loadSavedParties()]);
}

function showDashboardView() {
  $("view-dashboard").classList.remove("hidden");
  $("view-editor").classList.add("hidden");
  $("nav-dashboard").classList.add("active");
  $("nav-new-bill").classList.remove("active");
}

function showEditorView() {
  $("view-dashboard").classList.add("hidden");
  $("view-editor").classList.remove("hidden");
  $("nav-dashboard").classList.remove("active");
  $("nav-new-bill").classList.add("active");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function loadBills(search = "") {
  try {
    const query = search ? `?search=${encodeURIComponent(search)}` : "";
    const res = await apiFetch(`/api/bills${query}`);
    const data = await res.json();
    state.bills = data.bills || [];
    renderDashboard(data.summary || {});
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function loadNextNo() {
  try {
    const res = await apiFetch("/api/bills/next-no");
    const data = await res.json();
    state.nextNo = data.next_no || "1";
    $("kpi-next-no").textContent = `#${state.nextNo}`;
  } catch {
    state.nextNo = "1";
  }
}

async function loadSavedParties() {
  try {
    const res = await apiFetch("/api/parties");
    const data = await res.json();
    state.parties = {
      consigner: data.consigner || [],
      consignee: data.consignee || [],
    };
    populatePartySelects();
  } catch {
    state.parties = { consigner: [], consignee: [] };
  }
}

function populatePartySelects() {
  const fill = (selectId, label, items) => {
    const sel = $(selectId);
    sel.innerHTML = `<option value="">${label}</option>`;
    items.forEach((p, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = `${p.name}${p.state ? " (" + p.state + ")" : ""}`;
      sel.appendChild(opt);
    });
  };
  fill("pick-consigner", "Quick Pick Consigner...", state.parties.consigner);
  fill("pick-consignee", "Quick Pick Consignee...", state.parties.consignee);
}

function renderDashboard(summary) {
  $("kpi-total-bills").textContent = String(summary.total_bills ?? state.bills.length);
  $("kpi-total-gross").textContent = `Rs. ${formatIndianCurrency(summary.total_gross || 0) || "0"}`;
  $("kpi-total-weight").textContent = `${formatIndianCurrency(summary.total_weight || 0) || "0"} KGS`;
  $("kpi-next-no").textContent = `#${state.nextNo}`;

  const tbody = $("bills-tbody");
  const emptyState = $("empty-bills-state");
  tbody.innerHTML = "";

  if (!state.bills.length) {
    emptyState.classList.remove("hidden");
    return;
  }
  emptyState.classList.add("hidden");

  for (const bill of state.bills) {
    const totalWt = (bill.items || [])
      .map((i) => String(i.weight_kgs || "").trim())
      .filter(Boolean)
      .join(", ");

    const tr = document.createElement("tr");
    if (state.highlightBillId && bill.id === state.highlightBillId) {
      tr.classList.add("row-highlight");
    }
    tr.innerHTML = `
      <td><span class="consignment-badge">#${escapeHtml(bill.consignment_no)}</span></td>
      <td>${escapeHtml(bill.consignment_date)}</td>
      <td class="party-cell">
        <strong>${escapeHtml(bill.consigner_name)}</strong>
        <small>${escapeHtml(bill.consigner_state || bill.consigner_gstin || "")}</small>
      </td>
      <td class="party-cell">
        <strong>${escapeHtml(bill.consignee_name)}</strong>
        <small>${escapeHtml(bill.consignee_state || bill.consignee_gstin || "")}</small>
      </td>
      <td>${escapeHtml(totalWt || "-")}</td>
      <td><strong>Rs. ${escapeHtml(formatIndianCurrency(bill.gross_amount) || "0")}</strong></td>
      <td class="party-cell">
        <strong>${escapeHtml(bill.ewb_no || "-")}</strong>
        <small>${escapeHtml(bill.delivery_source || "")}</small>
      </td>
      <td class="actions-col">
        <div class="row-actions">
          <button type="button" class="act-btn view" data-action="view" data-id="${bill.id}">View</button>
          <button type="button" class="act-btn edit" data-action="edit" data-id="${bill.id}">Edit</button>
          <button type="button" class="act-btn download" data-action="download" data-id="${bill.id}">Download</button>
          <button type="button" class="act-btn" data-action="duplicate" data-id="${bill.id}" title="Duplicate as New Bill">Copy</button>
          <button type="button" class="act-btn del" data-action="delete" data-id="${bill.id}" title="Delete Bill">✕</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  }
}

// ---------------------------------------------------------------------------
// Bill Editor (Create / Edit / Duplicate)
// ---------------------------------------------------------------------------

function syncHeaderDisplayFromSettings() {
  $("disp-company-name").textContent = $("f-company-name").value || "SLV ROADLINES";
  $("disp-addr1").textContent = $("f-addr1").value;
  $("disp-addr2").textContent = $("f-addr2").value;
  $("disp-email").textContent = $("f-company-email").value;
  $("disp-mobile").textContent = $("f-company-mobile").value;
  $("disp-rcm-banner").textContent = $("f-rcm-banner").value;
  $("disp-our-gstin").textContent = $("f-our-gstin").value;
  $("disp-our-state").textContent = $("f-our-state").value;
  $("disp-our-state-code").textContent = $("f-our-state-code").value;

  $("disp-bank-name").textContent = $("f-bank-name").value;
  $("disp-bank-ac").textContent = $("f-bank-ac").value;
  $("disp-bank-ifsc").textContent = $("f-bank-ifsc").value;
  $("disp-bank-branch").textContent = $("f-bank-branch").value;
  $("disp-sign-company").textContent = $("f-company-name").value || "SLV ROADLINES";
  $("disp-jurisdiction").textContent = $("f-jurisdiction").value;
}

function addItemRow(item = { sl_no: "", particulars: "", weight_kgs: "", amount: "" }) {
  const tbody = $("items-tbody");
  const idx = tbody.children.length + 1;
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td><input type="text" class="sheet-input center-input item-sl" value="${escapeHtml(item.sl_no || idx)}" /></td>
    <td><input type="text" class="sheet-input item-part" value="${escapeHtml(item.particulars || "")}" placeholder="e.g. FREIGHT CHARGES FOR OUTSTATION" /></td>
    <td><input type="text" class="sheet-input num-input item-wt" value="${escapeHtml(item.weight_kgs ?? "")}" placeholder="e.g. 25.000" /></td>
    <td><input type="number" step="0.01" min="0" class="sheet-input num-input item-amt" value="${item.amount !== undefined && item.amount !== "" ? escapeHtml(item.amount) : ""}" placeholder="0" /></td>
    <td class="no-print" style="text-align:center;">
      <button type="button" class="remove-row-btn" title="Remove row">×</button>
    </td>
  `;
  tbody.appendChild(tr);

  tr.querySelector(".item-amt").addEventListener("input", recalculateTotals);
  tr.querySelector(".remove-row-btn").addEventListener("click", () => {
    if (tbody.children.length <= 1) {
      tr.querySelector(".item-part").value = "";
      tr.querySelector(".item-wt").value = "";
      tr.querySelector(".item-amt").value = "";
    } else {
      tr.remove();
      renumberItems();
    }
    recalculateTotals();
  });
}

function renumberItems() {
  const rows = $("items-tbody").querySelectorAll("tr");
  rows.forEach((tr, i) => {
    tr.querySelector(".item-sl").value = String(i + 1);
  });
}

function recalculateTotals() {
  let net = 0;
  $("items-tbody")
    .querySelectorAll(".item-amt")
    .forEach((inp) => {
      const val = parseFloat(inp.value);
      if (Number.isFinite(val)) net += val;
    });

  const pf = parseFloat($("f-pf-charges").value) || 0;
  const other = parseFloat($("f-other-charges").value) || 0;
  const gross = net + pf + other;

  $("disp-net-amount").textContent = formatIndianCurrency(net) || "0";
  $("disp-gross-amount").textContent = formatIndianCurrency(gross) || "0";

  if ($("auto-words-check").checked) {
    $("f-amount-words").value = numberToIndianWords(gross);
  }
}

function resetEditorDefaults(nextNoVal) {
  state.editingBillId = null;
  $("editor-heading").textContent = "Generate New Consignment Bill";
  $("editor-subheading").textContent = "Exact SLV Roadlines Excel Format · Live Calculations";
  $("save-bill-btn").textContent = "Save Bill to Dashboard";
  $("top-save-bill-btn").textContent = "Save to Dashboard";

  $("f-company-name").value = "SLV ROADLINES";
  $("f-addr1").value = "2Nd Floor, Building No. 251/365/288/21 Madhugiri Road,";
  $("f-addr2").value = "Near Canara Bank, Dobaspet Industrial Area, Bengaluru Rural- 562 111.";
  $("f-company-email").value = "Arunkumarm0919@gmail.com";
  $("f-company-mobile").value = "6362710919";
  $("f-rcm-banner").value = "GST PAYABLE BY CUSTOMER UNDER RCM BASIS";
  $("f-our-gstin").value = "29DWNPA8908M1ZS";
  $("f-our-state").value = "Karnataka";
  $("f-our-state-code").value = "29";
  $("f-bank-name").value = "SLV ROADLINES";
  $("f-bank-ac").value = "50200125710826";
  $("f-bank-ifsc").value = "HDFC0002736";
  $("f-bank-branch").value = "DOBBASPET";
  $("f-jurisdiction").value = "Subject to Bangalore Jurisdiction";
  syncHeaderDisplayFromSettings();

  $("f-consignment-no").value = nextNoVal;
  $("f-consignment-date").value = todayFormatted();

  $("f-consigner-name").value = "";
  $("f-consigner-address").value = "";
  $("f-consigner-state").value = "";
  $("f-consigner-code").value = "";
  $("f-consigner-gstin").value = "";

  $("f-consignee-name").value = "";
  $("f-consignee-address").value = "";
  $("f-consignee-state").value = "";
  $("f-consignee-code").value = "";
  $("f-consignee-gstin").value = "";

  $("items-tbody").innerHTML = "";
  addItemRow({ sl_no: "1", particulars: "FREIGHT CHARGES FOR OUTSTATION", weight_kgs: "", amount: "" });

  $("f-pf-charges").value = "";
  $("f-other-charges").value = "";
  $("auto-words-check").checked = true;
  $("f-ewb-no").value = "";
  $("f-valid-up-to").value = "";
  $("f-value-of-goods").value = "";
  $("f-delivery-source").value = "";
  recalculateTotals();
}

function populateEditorWithBill(bill, asDuplicate = false) {
  resetEditorDefaults(state.nextNo);

  if (!asDuplicate) {
    state.editingBillId = bill.id;
    $("editor-heading").textContent = `Edit Consignment Bill #${bill.consignment_no}`;
    $("editor-subheading").textContent = "Modify any field and save updates immediately.";
    $("save-bill-btn").textContent = "Update Bill in Dashboard";
    $("top-save-bill-btn").textContent = "Update Bill";
    $("f-consignment-no").value = bill.consignment_no || "";
    $("f-consignment-date").value = bill.consignment_date || todayFormatted();
  } else {
    state.editingBillId = null;
    $("editor-heading").textContent = `Duplicate Bill (from #${bill.consignment_no})`;
    $("editor-subheading").textContent = "Pre-filled from previous consignment with next number.";
    $("f-consignment-no").value = state.nextNo;
    $("f-consignment-date").value = todayFormatted();
  }

  $("f-company-name").value = bill.company_name || "SLV ROADLINES";
  $("f-addr1").value = bill.company_address_line1 || "";
  $("f-addr2").value = bill.company_address_line2 || "";
  $("f-company-email").value = bill.company_email || "";
  $("f-company-mobile").value = bill.company_mobile || "";
  $("f-rcm-banner").value = bill.rcm_banner || "GST PAYABLE BY CUSTOMER UNDER RCM BASIS";
  $("f-our-gstin").value = bill.our_gstin || "";
  $("f-our-state").value = bill.our_state || "";
  $("f-our-state-code").value = bill.our_state_code || "";
  $("f-bank-name").value = bill.bank_name || "";
  $("f-bank-ac").value = bill.bank_account_no || "";
  $("f-bank-ifsc").value = bill.bank_ifsc || "";
  $("f-bank-branch").value = bill.bank_branch || "";
  $("f-jurisdiction").value = bill.jurisdiction_note || "Subject to Bangalore Jurisdiction";
  syncHeaderDisplayFromSettings();

  $("f-consigner-name").value = bill.consigner_name || "";
  $("f-consigner-address").value = bill.consigner_address || "";
  $("f-consigner-state").value = bill.consigner_state || "";
  $("f-consigner-code").value = bill.consigner_code || "";
  $("f-consigner-gstin").value = bill.consigner_gstin || "";

  $("f-consignee-name").value = bill.consignee_name || "";
  $("f-consignee-address").value = bill.consignee_address || "";
  $("f-consignee-state").value = bill.consignee_state || "";
  $("f-consignee-code").value = bill.consignee_code || "";
  $("f-consignee-gstin").value = bill.consignee_gstin || "";

  $("items-tbody").innerHTML = "";
  const items = bill.items && bill.items.length ? bill.items : [{ sl_no: "1", particulars: "", weight_kgs: "", amount: "" }];
  items.forEach((it) => addItemRow(it));

  $("f-pf-charges").value = bill.pf_charges ? String(bill.pf_charges) : "";
  $("f-other-charges").value = bill.other_charges ? String(bill.other_charges) : "";
  $("f-amount-words").value = bill.amount_in_words || "";
  $("auto-words-check").checked = !bill.amount_in_words || bill.amount_in_words === numberToIndianWords(bill.gross_amount);

  $("f-ewb-no").value = bill.ewb_no || "";
  $("f-valid-up-to").value = bill.valid_up_to || "";
  $("f-value-of-goods").value = bill.value_of_goods || "";
  $("f-delivery-source").value = bill.delivery_source || "";

  recalculateTotals();
}

function loadExcelSample() {
  populateEditorWithBill(
    {
      consignment_no: state.editingBillId ? $("f-consignment-no").value : state.nextNo,
      consignment_date: "12/8/2026",
      company_name: "SLV ROADLINES",
      company_address_line1: "2Nd Floor, Building No. 251/365/288/21 Madhugiri Road,",
      company_address_line2: "Near Canara Bank, Dobaspet Industrial Area, Bengaluru Rural- 562 111.",
      company_email: "Arunkumarm0919@gmail.com",
      company_mobile: "6362710919",
      rcm_banner: "GST PAYABLE BY CUSTOMER UNDER RCM BASIS",
      our_gstin: "29DWNPA8908M1ZS",
      our_state: "Karnataka",
      our_state_code: "29",
      consigner_name: "MAHESHWARI PLYWOODS",
      consigner_address: "NO.39,31ST CROSS,5TH BLOCK\nRAJAJINAGAR,BANGALORE-560010",
      consigner_state: "KARNATAKA",
      consigner_code: "29",
      consigner_gstin: "29AEGPM7400J1ZC",
      consignee_name: "AMBIKA ENTERPRISES",
      consignee_address: "#27-12-35,CHELTA BAZAR\nGOVERNORPET\nVIJAYAWADA-520002",
      consignee_state: "ANDHRA PRADESH",
      consignee_code: "37",
      consignee_gstin: "37AEVPS1565D1Z1",
      items: [
        {
          sl_no: "1",
          particulars: "FREIGHT CHARGES FOR OUTSTATION",
          weight_kgs: "25.000",
          amount: 47000,
        },
      ],
      pf_charges: 0,
      other_charges: 0,
      gross_amount: 47000,
      amount_in_words: "Forty Seven Thousand Rupees Only",
      ewb_no: "",
      valid_up_to: "",
      value_of_goods: "1395635",
      delivery_source: "",
      bank_name: "SLV ROADLINES",
      bank_account_no: "50200125710826",
      bank_ifsc: "HDFC0002736",
      bank_branch: "DOBBASPET",
      jurisdiction_note: "Subject to Bangalore Jurisdiction",
    },
    !state.editingBillId
  );
  showToast("Loaded sample values from your Excel sheet.", "info");
}

function collectBillFormPayload() {
  const consignmentNo = $("f-consignment-no").value.trim();
  const consignmentDate = $("f-consignment-date").value.trim();
  const consignerName = $("f-consigner-name").value.trim();
  const consigneeName = $("f-consignee-name").value.trim();

  if (!consignmentNo) {
    $("f-consignment-no").focus();
    throw new Error("Please enter Consignment No.");
  }
  if (!consignmentDate) {
    $("f-consignment-date").focus();
    throw new Error("Please enter Consignment Date.");
  }
  if (!consignerName) {
    $("f-consigner-name").focus();
    throw new Error("Please enter Consigner Name.");
  }
  if (!consigneeName) {
    $("f-consignee-name").focus();
    throw new Error("Please enter Consignee Name.");
  }

  const items = [];
  $("items-tbody")
    .querySelectorAll("tr")
    .forEach((tr, idx) => {
      const particulars = tr.querySelector(".item-part").value.trim();
      const weight_kgs = tr.querySelector(".item-wt").value.trim();
      const amtRaw = tr.querySelector(".item-amt").value;
      const amount = parseFloat(amtRaw) || 0;
      if (particulars || weight_kgs || amount > 0) {
        items.push({
          sl_no: tr.querySelector(".item-sl").value.trim() || String(idx + 1),
          particulars,
          weight_kgs,
          amount,
        });
      }
    });

  if (!items.length) {
    throw new Error("Please enter at least one particular / freight charge row.");
  }

  return {
    consignment_no: consignmentNo,
    consignment_date: consignmentDate,
    company_name: $("f-company-name").value.trim() || "SLV ROADLINES",
    company_address_line1: $("f-addr1").value.trim(),
    company_address_line2: $("f-addr2").value.trim(),
    company_email: $("f-company-email").value.trim(),
    company_mobile: $("f-company-mobile").value.trim(),
    rcm_banner: $("f-rcm-banner").value.trim(),
    our_gstin: $("f-our-gstin").value.trim(),
    our_state: $("f-our-state").value.trim(),
    our_state_code: $("f-our-state-code").value.trim(),
    consigner_name: consignerName,
    consigner_address: $("f-consigner-address").value.trim(),
    consigner_state: $("f-consigner-state").value.trim(),
    consigner_code: $("f-consigner-code").value.trim(),
    consigner_gstin: $("f-consigner-gstin").value.trim().toUpperCase(),
    consignee_name: consigneeName,
    consignee_address: $("f-consignee-address").value.trim(),
    consignee_state: $("f-consignee-state").value.trim(),
    consignee_code: $("f-consignee-code").value.trim(),
    consignee_gstin: $("f-consignee-gstin").value.trim().toUpperCase(),
    items,
    pf_charges: parseFloat($("f-pf-charges").value) || 0,
    other_charges: parseFloat($("f-other-charges").value) || 0,
    amount_in_words: $("f-amount-words").value.trim(),
    ewb_no: $("f-ewb-no").value.trim(),
    valid_up_to: $("f-valid-up-to").value.trim(),
    value_of_goods: $("f-value-of-goods").value.trim(),
    delivery_source: $("f-delivery-source").value.trim(),
    bank_name: $("f-bank-name").value.trim(),
    bank_account_no: $("f-bank-ac").value.trim(),
    bank_ifsc: $("f-bank-ifsc").value.trim().toUpperCase(),
    bank_branch: $("f-bank-branch").value.trim(),
    jurisdiction_note: $("f-jurisdiction").value.trim(),
  };
}

async function saveBill({ downloadPdf = false } = {}) {
  let payload;
  try {
    payload = collectBillFormPayload();
  } catch (err) {
    showToast(err.message, "error");
    return;
  }

  const saveBtn = $("save-bill-btn");
  const topSaveBtn = $("top-save-bill-btn");
  const dlBtn = $("save-download-btn");
  saveBtn.disabled = true;
  if (topSaveBtn) topSaveBtn.disabled = true;
  dlBtn.disabled = true;

  try {
    const isEdit = Boolean(state.editingBillId);
    const url = isEdit ? `/api/bills/${state.editingBillId}` : "/api/bills";
    const method = isEdit ? "PUT" : "POST";

    const res = await apiFetch(url, {
      method,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    const saved = data.bill;

    state.highlightBillId = saved.id;
    $("bill-search").value = "";
    showToast(
      isEdit ? `Bill #${saved.consignment_no} updated in Dashboard!` : `Bill #${saved.consignment_no} saved to Dashboard!`,
      "success"
    );
    await Promise.all([loadBills(""), loadNextNo(), loadSavedParties()]);
    state.highlightBillId = null;

    if (downloadPdf) {
      await downloadBillPdf(saved.id, saved.consignment_no);
    }
    showDashboardView();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    saveBtn.disabled = false;
    if (topSaveBtn) topSaveBtn.disabled = false;
    dlBtn.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// View, Download PDF & Delete Actions
// ---------------------------------------------------------------------------

function buildReadOnlySheetHtml(bill) {
  const items = bill.items || [];
  let itemRowsHtml = items
    .map(
      (it, i) => `
        <tr>
          <td style="text-align:center;">${escapeHtml(it.sl_no || i + 1)}</td>
          <td>${escapeHtml(it.particulars)}</td>
          <td class="num-cell">${escapeHtml(it.weight_kgs)}</td>
          <td class="num-cell">${escapeHtml(formatIndianCurrency(it.amount))}</td>
        </tr>
      `
    )
    .join("");

  const spacerPx = Math.max(40, 175 - items.length * 26);
  itemRowsHtml += `
    <tr class="items-spacer-row" style="height:${spacerPx}px;">
      <td>&nbsp;</td><td></td><td></td><td></td>
    </tr>
  `;

  const valGoodsRaw = String(bill.value_of_goods || "").trim();
  const valGoodsDisp = /^\d+(\.\d+)?$/.test(valGoodsRaw) ? formatIndianCurrency(valGoodsRaw) : valGoodsRaw;

  return `
    <div class="excel-sheet excel-sheet--clean">
      <div class="sheet-header-row">
        <div class="sheet-logo-cell">
          <img src="/static/assets/slv-roadlines-logo.png" alt="SLV Roadlines Photo" class="sheet-logo-img" />
        </div>
        <div class="sheet-company-cell">
          <div class="sheet-company-title">${escapeHtml(bill.company_name || "SLV ROADLINES")}</div>
          <div class="sheet-company-line">${escapeHtml(bill.company_address_line1)}</div>
          <div class="sheet-company-line">${escapeHtml(bill.company_address_line2)}</div>
          <div class="sheet-company-contact">
            <span><strong>E MAIL:</strong> ${escapeHtml(bill.company_email)}</span>
            <span><strong>MOB no :</strong> ${escapeHtml(bill.company_mobile)}</span>
          </div>
        </div>
      </div>

      <div class="sheet-rcm-banner">${escapeHtml(bill.rcm_banner || "GST PAYABLE BY CUSTOMER UNDER RCM BASIS")}</div>

      <table class="sheet-table meta-grid-table">
        <tbody>
          <tr>
            <td colspan="2" class="bold-cell">OUR GSTIN: ${escapeHtml(bill.our_gstin)}</td>
            <td colspan="2" class="muted-cell">Official Consignment Bill</td>
          </tr>
          <tr>
            <td class="label-cell">State:</td>
            <td>${escapeHtml(bill.our_state)}</td>
            <td class="label-cell">CONSIGNMENT NO :</td>
            <td class="bold-cell">${escapeHtml(bill.consignment_no)}</td>
          </tr>
          <tr>
            <td class="label-cell">State Code:</td>
            <td>${escapeHtml(bill.our_state_code)}</td>
            <td class="label-cell">CONSIGNMENT Date:</td>
            <td>${escapeHtml(bill.consignment_date)}</td>
          </tr>
        </tbody>
      </table>

      <table class="sheet-table party-grid-table">
        <thead>
          <tr>
            <th colspan="2">Details of Consigner</th>
            <th colspan="2">Details of Consignee</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="label-cell">Name</td>
            <td class="bold-cell">${escapeHtml(bill.consigner_name)}</td>
            <td class="label-cell">Name</td>
            <td class="bold-cell">${escapeHtml(bill.consignee_name)}</td>
          </tr>
          <tr>
            <td class="label-cell">Address</td>
            <td class="view-value">${escapeHtml(bill.consigner_address)}</td>
            <td class="label-cell">Address</td>
            <td class="view-value">${escapeHtml(bill.consignee_address)}</td>
          </tr>
          <tr>
            <td class="label-cell">State</td>
            <td>${escapeHtml(bill.consigner_state)}</td>
            <td class="label-cell">State</td>
            <td>${escapeHtml(bill.consignee_state)}</td>
          </tr>
          <tr>
            <td class="label-cell">Code:</td>
            <td>${escapeHtml(bill.consigner_code)}</td>
            <td class="label-cell">Code:</td>
            <td>${escapeHtml(bill.consignee_code)}</td>
          </tr>
          <tr>
            <td class="label-cell">GSTIN:</td>
            <td class="bold-cell">${escapeHtml(bill.consigner_gstin)}</td>
            <td class="label-cell">GSTIN:</td>
            <td class="bold-cell">${escapeHtml(bill.consignee_gstin)}</td>
          </tr>
        </tbody>
      </table>

      <table class="sheet-table items-grid-table">
        <thead>
          <tr>
            <th class="col-sl">SL No.</th>
            <th class="col-part">Particulars</th>
            <th class="col-wt">WEIGHT KGS.</th>
            <th class="col-amt">Amount<br />(In Rs.)</th>
          </tr>
        </thead>
        <tbody>
          ${itemRowsHtml}
        </tbody>
      </table>

      <table class="sheet-table totals-grid-table">
        <tbody>
          <tr>
            <td colspan="2" rowspan="4" class="words-cell">
              <strong>Amount in Words :</strong><br />
              <div style="margin-top:6px; font-weight:600;">${escapeHtml(bill.amount_in_words)}</div>
            </td>
            <td class="label-cell">Net Amount</td>
            <td class="num-cell bold-cell">${escapeHtml(formatIndianCurrency(bill.net_amount) || "0")}</td>
          </tr>
          <tr>
            <td class="label-cell">Add: P &amp; F Charges</td>
            <td class="num-cell">${bill.pf_charges ? escapeHtml(formatIndianCurrency(bill.pf_charges)) : "-"}</td>
          </tr>
          <tr>
            <td class="label-cell">Add: Other Charges</td>
            <td class="num-cell">${bill.other_charges ? escapeHtml(formatIndianCurrency(bill.other_charges)) : "-"}</td>
          </tr>
          <tr class="gross-row">
            <td class="label-cell">Gross Amt.Total</td>
            <td class="num-cell bold-cell">${escapeHtml(formatIndianCurrency(bill.gross_amount) || "0")}</td>
          </tr>
          <tr>
            <td class="label-cell">EWB NO:</td>
            <td>${escapeHtml(bill.ewb_no)}</td>
            <td class="label-cell" rowspan="3">Delivery Source:</td>
            <td rowspan="3" class="view-value">${escapeHtml(bill.delivery_source)}</td>
          </tr>
          <tr>
            <td class="label-cell">VALID UP TO :</td>
            <td>${escapeHtml(bill.valid_up_to)}</td>
          </tr>
          <tr>
            <td class="label-cell">VALUE OF GOODS Rs.:</td>
            <td class="bold-cell">${escapeHtml(valGoodsDisp)}</td>
          </tr>
        </tbody>
      </table>

      <table class="sheet-table footer-grid-table">
        <tbody>
          <tr>
            <td class="bank-cell">
              <div class="bold-cell">OUR BANK DETAILS</div>
              <div><strong>NAME &nbsp;&nbsp;&nbsp;&nbsp;:</strong> ${escapeHtml(bill.bank_name)}</div>
              <div><strong>A/C NO. :</strong> ${escapeHtml(bill.bank_account_no)}</div>
              <div><strong>IFSC. &nbsp;&nbsp;&nbsp;&nbsp;:</strong> ${escapeHtml(bill.bank_ifsc)}</div>
              <div><strong>BRANCH :</strong> ${escapeHtml(bill.bank_branch)}</div>
            </td>
            <td class="sign-cell">
              <div class="bold-cell">For ${escapeHtml(bill.company_name || "SLV ROADLINES")}</div>
              <div class="sign-space"></div>
              <div class="bold-cell">Proprietor/ Authorised Signatory</div>
            </td>
          </tr>
          <tr>
            <td colspan="2" class="bold-cell">${escapeHtml(bill.jurisdiction_note || "Subject to Bangalore Jurisdiction")}</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;
}

function openViewModal(bill) {
  state.viewingBill = bill;
  $("view-modal-title").textContent = `Consignment Bill #${bill.consignment_no}`;
  $("view-modal-subtitle").textContent = `${bill.consigner_name} → ${bill.consignee_name} (${bill.consignment_date})`;
  $("view-sheet-container").innerHTML = buildReadOnlySheetHtml(bill);
  $("view-modal").classList.remove("hidden");
  document.body.classList.add("modal-open");
}

function closeViewModal() {
  $("view-modal").classList.add("hidden");
  document.body.classList.remove("modal-open");
  state.viewingBill = null;
}

async function downloadBillPdf(billId, consignmentNo) {
  try {
    await detectBackendMode();
    const safeNo = String(consignmentNo || billId).replace(/[^a-zA-Z0-9_-]/g, "");

    if (state.localMode) {
      let bill = state.bills.find((b) => b.id === billId);
      if (!bill) {
        const res = await apiFetch(`/api/bills/${billId}`);
        const data = await res.json();
        bill = data.bill;
      }
      if (!bill) {
        throw new Error("Bill not found.");
      }
      if (!state.viewingBill || state.viewingBill.id !== bill.id) {
        openViewModal(bill);
      }
      const prevTitle = document.title;
      document.title = `SLV_Consignment_Bill_${safeNo || billId}`;
      const restoreTitle = () => {
        document.title = prevTitle;
        window.removeEventListener("afterprint", restoreTitle);
      };
      window.addEventListener("afterprint", restoreTitle);
      showToast("Choose 'Save as PDF' in the print dialog to save your A4 PDF.", "info");
      setTimeout(() => {
        window.print();
        setTimeout(restoreTitle, 2000);
      }, 150);
      return;
    }

    showToast("Generating PDF bill...", "info");
    const res = await apiFetch(`/api/bills/${billId}/pdf`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `SLV_Consignment_Bill_${safeNo || billId}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Downloaded SLV_Consignment_Bill_${safeNo || billId}.pdf`, "success");
  } catch (err) {
    showToast(err.message, "error");
  }
}

function openDeleteModal(bill) {
  state.deletingBillId = bill.id;
  $("delete-modal-text").textContent = `Delete Consignment Bill #${bill.consignment_no} (${bill.consigner_name} → ${bill.consignee_name})? This cannot be undone.`;
  $("delete-modal").classList.remove("hidden");
}

function closeDeleteModal() {
  state.deletingBillId = null;
  $("delete-modal").classList.add("hidden");
}

async function confirmDeleteBill() {
  if (!state.deletingBillId) return;
  try {
    await apiFetch(`/api/bills/${state.deletingBillId}`, { method: "DELETE" });
    closeDeleteModal();
    showToast("Bill deleted.", "success");
    await Promise.all([loadBills($("bill-search").value), loadNextNo()]);
  } catch (err) {
    showToast(err.message, "error");
  }
}

// ---------------------------------------------------------------------------
// Event Wiring & Bootstrap
// ---------------------------------------------------------------------------

function bindEvents() {
  // FX toggles
  $("auth-fx-toggle").addEventListener("click", toggleFx);
  $("app-fx-toggle").addEventListener("click", toggleFx);

  // Auth tabs & links
  $("tab-login").addEventListener("click", () => switchAuthTab("login"));
  $("tab-signup").addEventListener("click", () => switchAuthTab("signup"));
  $("goto-signup").addEventListener("click", () => switchAuthTab("signup"));
  $("goto-login").addEventListener("click", () => switchAuthTab("login"));

  // Password visibility toggles
  document.querySelectorAll(".toggle-pw").forEach((btn) => {
    btn.addEventListener("click", () => {
      const inp = $(btn.dataset.target);
      const hidden = inp.type === "password";
      inp.type = hidden ? "text" : "password";
      btn.textContent = hidden ? "Hide" : "Show";
    });
  });

  $("signup-form").addEventListener("submit", handleRegister);
  $("login-form").addEventListener("submit", handleLogin);
  $("logout-btn").addEventListener("click", () => handleLogout(true));

  // Nav & Dashboard buttons
  $("nav-dashboard").addEventListener("click", () => {
    showDashboardView();
    loadBills($("bill-search").value);
  });

  const openNewBill = () => {
    resetEditorDefaults(state.nextNo);
    showEditorView();
  };
  $("nav-new-bill").addEventListener("click", openNewBill);
  $("hero-new-bill-btn").addEventListener("click", openNewBill);
  $("empty-new-bill-btn").addEventListener("click", openNewBill);
  $("back-to-dashboard").addEventListener("click", showDashboardView);
  $("cancel-edit-btn").addEventListener("click", showDashboardView);

  // Search with debounce
  let searchTimer = null;
  $("bill-search").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadBills(e.target.value), 220);
  });
  $("refresh-bills-btn").addEventListener("click", () => loadBills($("bill-search").value));

  // Table row actions
  $("bills-tbody").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const bill = state.bills.find((b) => b.id === id);
    if (!bill) return;

    const action = btn.dataset.action;
    if (action === "view") openViewModal(bill);
    if (action === "edit") {
      populateEditorWithBill(bill, false);
      showEditorView();
    }
    if (action === "duplicate") {
      populateEditorWithBill(bill, true);
      showEditorView();
    }
    if (action === "download") downloadBillPdf(bill.id, bill.consignment_no);
    if (action === "delete") openDeleteModal(bill);
  });

  // Editor live helpers
  $("add-item-row").addEventListener("click", () => addItemRow());
  $("f-pf-charges").addEventListener("input", recalculateTotals);
  $("f-other-charges").addEventListener("input", recalculateTotals);
  $("auto-words-check").addEventListener("change", recalculateTotals);
  $("load-sample-btn").addEventListener("click", loadExcelSample);
  $("toggle-company-settings").addEventListener("click", () => {
    $("company-settings-drawer").classList.toggle("hidden");
  });

  // Calendar date pickers
  const wireDatePicker = (textId, pickerId) => {
    const textInput = $(textId);
    const picker = $(pickerId);
    if (!textInput || !picker) return;
    const syncToPicker = () => {
      const iso = toIsoDate(textInput.value);
      picker.value = iso || "";
    };
    picker.addEventListener("mousedown", syncToPicker);
    picker.addEventListener("focus", syncToPicker);
    picker.addEventListener("click", () => {
      syncToPicker();
      if (typeof picker.showPicker === "function") {
        try {
          picker.showPicker();
        } catch {
          // Fallback to native browser indicator click
        }
      }
    });
    picker.addEventListener("change", () => {
      if (picker.value) {
        textInput.value = fromIsoDate(picker.value);
      }
    });
  };
  wireDatePicker("f-consignment-date", "f-consignment-date-picker");
  wireDatePicker("f-valid-up-to", "f-valid-up-to-picker");

  // Auto state code lookup
  $("f-consigner-state").addEventListener("input", (e) => {
    const code = lookupStateCode(e.target.value);
    if (code) $("f-consigner-code").value = code;
  });
  $("f-consignee-state").addEventListener("input", (e) => {
    const code = lookupStateCode(e.target.value);
    if (code) $("f-consignee-code").value = code;
  });

  // Quick-pick saved parties
  $("pick-consigner").addEventListener("change", (e) => {
    const idx = e.target.value;
    if (idx === "") return;
    const p = state.parties.consigner[Number(idx)];
    if (p) {
      $("f-consigner-name").value = p.name;
      $("f-consigner-address").value = p.address;
      $("f-consigner-state").value = p.state;
      $("f-consigner-code").value = p.code;
      $("f-consigner-gstin").value = p.gstin;
    }
    e.target.value = "";
  });
  $("pick-consignee").addEventListener("change", (e) => {
    const idx = e.target.value;
    if (idx === "") return;
    const p = state.parties.consignee[Number(idx)];
    if (p) {
      $("f-consignee-name").value = p.name;
      $("f-consignee-address").value = p.address;
      $("f-consignee-state").value = p.state;
      $("f-consignee-code").value = p.code;
      $("f-consignee-gstin").value = p.gstin;
    }
    e.target.value = "";
  });

  // Live company/bank settings sync
  [
    "f-company-name", "f-our-gstin", "f-company-email", "f-company-mobile",
    "f-addr1", "f-addr2", "f-rcm-banner", "f-our-state", "f-our-state-code",
    "f-bank-name", "f-bank-ac", "f-bank-ifsc", "f-bank-branch", "f-jurisdiction",
  ].forEach((id) => {
    $(id).addEventListener("input", syncHeaderDisplayFromSettings);
  });

  // Save bill form
  $("bill-form").addEventListener("submit", (e) => {
    e.preventDefault();
    saveBill({ downloadPdf: false });
  });
  $("top-save-bill-btn").addEventListener("click", () => saveBill({ downloadPdf: false }));
  $("save-download-btn").addEventListener("click", () => saveBill({ downloadPdf: true }));

  // View Modal buttons
  $("modal-close-btn").addEventListener("click", closeViewModal);
  $("view-modal").addEventListener("click", (e) => {
    if (e.target === $("view-modal")) closeViewModal();
  });
  $("modal-print-btn").addEventListener("click", () => window.print());
  $("modal-download-btn").addEventListener("click", () => {
    if (state.viewingBill) {
      downloadBillPdf(state.viewingBill.id, state.viewingBill.consignment_no);
    }
  });
  $("modal-edit-btn").addEventListener("click", () => {
    const b = state.viewingBill;
    if (!b) return;
    closeViewModal();
    populateEditorWithBill(b, false);
    showEditorView();
  });

  // Delete Modal buttons
  $("delete-cancel-btn").addEventListener("click", closeDeleteModal);
  $("delete-confirm-btn").addEventListener("click", confirmDeleteBill);
  $("delete-modal").addEventListener("click", (e) => {
    if (e.target === $("delete-modal")) closeDeleteModal();
  });
}

async function init() {
  state.bgController = initAnimatedBackground("bg-canvas");
  state.fxEnabled = state.bgController.isEnabled();
  syncFxButtons();
  bindEvents();

  if (state.token) {
    try {
      const res = await apiFetch("/api/auth/me");
      const data = await res.json();
      state.user = data.user;
      await enterWorkspace();
      return;
    } catch {
      state.token = "";
      localStorage.removeItem(TOKEN_KEY);
    }
  }
  $("auth-portal").classList.remove("hidden");
  $("app-shell").classList.add("hidden");
}

init();
