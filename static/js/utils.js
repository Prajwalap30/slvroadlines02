/**
 * Shared frontend utilities: Indian Rupee words, GST State Codes, currency formatting.
 */

export const INDIAN_STATE_CODES = {
  "jammu and kashmir": "01",
  "himachal pradesh": "02",
  "punjab": "03",
  "chandigarh": "04",
  "uttarakhand": "05",
  "haryana": "06",
  "delhi": "07",
  "rajasthan": "08",
  "uttar pradesh": "09",
  "bihar": "10",
  "sikkim": "11",
  "arunachal pradesh": "12",
  "nagaland": "13",
  "manipur": "14",
  "mizoram": "15",
  "tripura": "16",
  "meghalaya": "17",
  "assam": "18",
  "west bengal": "19",
  "jharkhand": "20",
  "odisha": "21",
  "chhattisgarh": "22",
  "madhya pradesh": "23",
  "gujarat": "24",
  "dadra and nagar haveli and daman and diu": "26",
  "maharashtra": "27",
  "karnataka": "29",
  "goa": "30",
  "lakshadweep": "31",
  "kerala": "32",
  "tamil nadu": "33",
  "puducherry": "34",
  "andaman and nicobar islands": "35",
  "telangana": "36",
  "andhra pradesh": "37",
  "ladakh": "38",
};

export function lookupStateCode(stateName) {
  if (!stateName) return "";
  const normalized = stateName.trim().toLowerCase().replace(/\./g, "");
  return INDIAN_STATE_CODES[normalized] || "";
}

const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
  "Seventeen", "Eighteen", "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n) {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return `${TENS[t]} ${ONES[o]}`.trim();
}

function threeDigits(n) {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts = [];
  if (h) parts.push(`${ONES[h]} Hundred`);
  if (rem) parts.push(twoDigits(rem));
  return parts.join(" ");
}

function rawWords(n) {
  if (n < 100) return twoDigits(n);
  if (n < 1000) return threeDigits(n);
  const th = Math.floor(n / 1000);
  const rem = n % 1000;
  return `${twoDigits(th)} Thousand${rem ? " " + threeDigits(rem) : ""}`.trim();
}

export function numberToIndianWords(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num === 0) return "Zero Rupees Only";

  const rounded = Math.round(Math.abs(num) * 100) / 100;
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);

  const crores = Math.floor(rupees / 10000000);
  let rem = rupees % 10000000;
  const lakhs = Math.floor(rem / 100000);
  rem = rem % 100000;
  const thousands = Math.floor(rem / 1000);
  rem = rem % 1000;

  const parts = [];
  if (crores) parts.push(`${rawWords(crores)} Crore`);
  if (lakhs) parts.push(`${twoDigits(lakhs)} Lakh`);
  if (thousands) parts.push(`${twoDigits(thousands)} Thousand`);
  if (rem) parts.push(threeDigits(rem));

  let res = `${parts.join(" ").trim() || "Zero"} Rupees`;
  if (paise) res += ` and ${twoDigits(paise)} Paise`;
  if (num < 0) res = `Minus ${res}`;
  return `${res} Only`;
}

export function formatIndianCurrency(val) {
  if (val === "" || val === null || val === undefined) return "";
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val);
  const isInt = Math.abs(num - Math.round(num)) < 1e-9;
  return num.toLocaleString("en-IN", {
    minimumFractionDigits: isInt ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function todayFormatted() {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function toIsoDate(str) {
  const s = String(str || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const match = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (!match) return "";
  const dd = match[1].padStart(2, "0");
  const mm = match[2].padStart(2, "0");
  const yyyy = match[3];
  if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return "";
  return `${yyyy}-${mm}-${dd}`;
}

export function fromIsoDate(iso) {
  const s = String(iso || "").trim();
  const match = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return s;
  return `${match[3]}/${match[2]}/${match[1]}`;
}
