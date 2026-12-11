# SLV Roadlines — Transportation Billing Portal

A web application for **SLV Roadlines** to create, edit, view, print, and download consignment transportation bills matching the uploaded Excel format (`Sheet1`), complete with user authentication, animated background, and automatic A4 PDF generation.

## Features
- **Front Auth Dashboard**: Sign In with username & password, or Create Account (Sign Up), with animated logistics route background.
- **Exact Excel Consignment Bill Format**:
  - Embedded **SLV Roadlines** logo/photo, company header, GSTIN (`29DWNPA8908M1ZS`), and RCM notice (`GST PAYABLE BY CUSTOMER UNDER RCM BASIS`).
  - Details of Consigner & Consignee (Name, Address, State, Code, GSTIN) with automatic GST State Code lookup and saved-party Quick Pick.
  - Dynamic Particulars table (`SL No.`, `Particulars`, `WEIGHT KGS.`, `Amount (In Rs.)`) with live Net Amount, P & F Charges, Other Charges, Gross Amt.Total, and automatic Indian Rupee Amount in Words.
  - EWB NO, Valid Up To, Value of Goods, Delivery Source, Bank Details, and Signatory block.
- **Bill Management**: View, Edit, Download PDF, Print, Duplicate (Copy), Search, and Delete saved bills.

## How to Run

```powershell
python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

Then open **http://127.0.0.1:8000** in your browser.
