"""PDF generator matching the SLV Roadlines Excel Consignment Bill layout."""

from __future__ import annotations

import io
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Table, TableStyle

from utils import format_indian_currency, number_to_indian_words

LOGO_PATH = Path(__file__).resolve().parent / "static" / "assets" / "slv-roadlines-logo.png"


def _p(text: str, style: ParagraphStyle) -> Paragraph:
    safe = escape(str(text or "")).replace("\n", "<br/>")
    return Paragraph(safe, style)


def generate_bill_pdf(bill: dict[str, Any]) -> bytes:
    """Render a single consignment bill into a crisp A4 PDF matching the Excel sheet."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=12 * mm,
        rightMargin=12 * mm,
        topMargin=12 * mm,
        bottomMargin=12 * mm,
        title=f"SLV_Consignment_Bill_{bill.get('consignment_no', '')}",
    )

    page_w = A4[0] - 24 * mm  # ~186mm

    # Typography styles
    base = ParagraphStyle("Base", fontName="Helvetica", fontSize=8.5, leading=11, textColor=colors.HexColor("#111827"))
    bold = ParagraphStyle("Bold", parent=base, fontName="Helvetica-Bold")
    small = ParagraphStyle("Small", parent=base, fontSize=8, leading=10.5)
    small_bold = ParagraphStyle("SmallBold", parent=small, fontName="Helvetica-Bold")
    center = ParagraphStyle("Center", parent=base, alignment=TA_CENTER)
    center_bold = ParagraphStyle("CenterBold", parent=bold, alignment=TA_CENTER)
    right = ParagraphStyle("Right", parent=base, alignment=TA_RIGHT)
    right_bold = ParagraphStyle("RightBold", parent=bold, alignment=TA_RIGHT)

    title_style = ParagraphStyle(
        "Title",
        fontName="Helvetica-Bold",
        fontSize=16,
        leading=19,
        alignment=TA_CENTER,
        textColor=colors.HexColor("#0F296B"),
    )
    subtitle_style = ParagraphStyle(
        "Subtitle",
        fontName="Helvetica",
        fontSize=8.3,
        leading=10.5,
        alignment=TA_CENTER,
        textColor=colors.HexColor("#1F2937"),
    )
    rcm_style = ParagraphStyle(
        "Rcm",
        fontName="Helvetica-Bold",
        fontSize=9,
        leading=12,
        alignment=TA_CENTER,
        textColor=colors.HexColor("#111827"),
    )

    # Outer border color (pure white cells matching original Excel print format)
    border_color = colors.HexColor("#1E293B")

    # 1. Header table (Logo left + Company Title & Contact right)
    logo_cell: Any = ""
    if LOGO_PATH.exists():
        logo_cell = Image(str(LOGO_PATH), width=34 * mm, height=22 * mm, kind="proportional")

    company_lines = (
        f"<b><font size='16' color='#0F296B'>{escape(bill.get('company_name', 'SLV ROADLINES'))}</font></b><br/>"
        f"<font size='8.3'>{escape(bill.get('company_address_line1', ''))}</font><br/>"
        f"<font size='8.3'>{escape(bill.get('company_address_line2', ''))}</font><br/>"
        f"<font size='8.3'><b>E MAIL:</b> {escape(bill.get('company_email', ''))}"
        f"&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;<b>MOB no :</b> {escape(bill.get('company_mobile', ''))}</font>"
    )
    header_table = Table(
        [
            [logo_cell, Paragraph(company_lines, subtitle_style)],
            [_p(bill.get("rcm_banner", "GST PAYABLE BY CUSTOMER UNDER RCM BASIS"), rcm_style), ""],
        ],
        colWidths=[38 * mm, page_w - 38 * mm],
    )
    header_table.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 1.1, border_color),
                ("LINEBELOW", (0, 0), (-1, 0), 0.8, border_color),
                ("SPAN", (0, 1), (1, 1)),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ALIGN", (0, 0), (0, 0), "CENTER"),
                ("TOPPADDING", (0, 0), (-1, 0), 6),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
                ("TOPPADDING", (0, 1), (-1, 1), 4),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 4),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )

    # 2. GSTIN + Consignment No/Date Table
    meta_col_widths = [24 * mm, 69 * mm, 44 * mm, page_w - 137 * mm]
    meta_table = Table(
        [
            [_p(f"OUR GSTIN: {bill.get('our_gstin', '')}", bold), "", "", ""],
            [
                _p("State:", bold),
                _p(bill.get("our_state", "Karnataka"), base),
                _p("CONSIGNMENT NO :", bold),
                _p(str(bill.get("consignment_no", "")), bold),
            ],
            [
                _p("State Code:", bold),
                _p(str(bill.get("our_state_code", "29")), base),
                _p("CONSIGNMENT Date:", bold),
                _p(str(bill.get("consignment_date", "")), base),
            ],
        ],
        colWidths=meta_col_widths,
    )
    meta_table.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 1.1, border_color),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, border_color),
                ("SPAN", (0, 0), (1, 0)),
                ("SPAN", (2, 0), (3, 0)),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 3.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )

    # 3. Details of Consigner & Details of Consignee
    half_w = page_w / 2.0
    label_w = 20 * mm
    val_w = half_w - label_w
    party_table = Table(
        [
            [
                _p("Details of Consigner", center_bold),
                "",
                _p("Details of Consignee", center_bold),
                "",
            ],
            [
                _p("Name", small_bold),
                _p(bill.get("consigner_name", ""), small_bold),
                _p("Name", small_bold),
                _p(bill.get("consignee_name", ""), small_bold),
            ],
            [
                _p("Address", small_bold),
                _p(bill.get("consigner_address", ""), small),
                _p("Address", small_bold),
                _p(bill.get("consignee_address", ""), small),
            ],
            [
                _p("State", small_bold),
                _p(bill.get("consigner_state", ""), small),
                _p("State", small_bold),
                _p(bill.get("consignee_state", ""), small),
            ],
            [
                _p("Code:", small_bold),
                _p(str(bill.get("consigner_code", "")), small),
                _p("Code:", small_bold),
                _p(str(bill.get("consignee_code", "")), small),
            ],
            [
                _p("GSTIN:", small_bold),
                _p(bill.get("consigner_gstin", ""), small_bold),
                _p("GSTIN:", small_bold),
                _p(bill.get("consignee_gstin", ""), small_bold),
            ],
        ],
        colWidths=[label_w, val_w, label_w, val_w],
    )
    party_table.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 1.1, border_color),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, border_color),
                ("LINEAFTER", (1, 0), (1, -1), 1.0, border_color),
                ("SPAN", (0, 0), (1, 0)),
                ("SPAN", (2, 0), (3, 0)),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 3.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )

    # 4. Line Items Table (columns only in body — no horizontal row lines)
    items = bill.get("items") or []
    item_rows: list[list[Any]] = [
        [
            _p("SL No.", center_bold),
            _p("Particulars", center_bold),
            _p("WEIGHT KGS.", center_bold),
            _p("Amount<br/>(In Rs.)", center_bold),
        ]
    ]
    for idx, item in enumerate(items):
        sl = str(item.get("sl_no") or (idx + 1))
        part = str(item.get("particulars") or "")
        wt = str(item.get("weight_kgs") or "")
        amt_raw = item.get("amount", 0)
        amt_str = format_indian_currency(amt_raw) if amt_raw not in ("", None) else ""
        item_rows.append(
            [
                _p(sl, center),
                _p(part, base),
                _p(wt, right),
                _p(amt_str, right),
            ]
        )

    # Single open spacer row at bottom for authentic Excel consignment height without row lines
    item_rows.append([_p(" ", base), _p(" ", base), _p(" ", base), _p(" ", base)])
    spacer_height = max(12.0, 56.0 - len(items) * 6.5) * mm
    row_heights = [None] + [None] * len(items) + [spacer_height]

    items_col_widths = [15 * mm, page_w - 75 * mm, 28 * mm, 32 * mm]
    items_table = Table(item_rows, colWidths=items_col_widths, rowHeights=row_heights)
    items_table.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 1.1, border_color),
                ("LINEBELOW", (0, 0), (-1, 0), 0.9, border_color),
                ("LINEBEFORE", (1, 0), (1, -1), 0.6, border_color),
                ("LINEBEFORE", (2, 0), (2, -1), 0.6, border_color),
                ("LINEBEFORE", (3, 0), (3, -1), 0.6, border_color),
                ("VALIGN", (0, 0), (-1, 0), "MIDDLE"),
                ("VALIGN", (0, 1), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, 0), 4),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 4),
                ("TOPPADDING", (0, 1), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 1), (-1, -1), 3),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )

    # 5. Totals + EWB / Value of Goods / Delivery Source
    net_amt = float(bill.get("net_amount") or 0)
    pf_amt = float(bill.get("pf_charges") or 0)
    other_amt = float(bill.get("other_charges") or 0)
    gross_amt = float(bill.get("gross_amount") or (net_amt + pf_amt + other_amt))
    words = bill.get("amount_in_words") or number_to_indian_words(gross_amt)
    val_goods = bill.get("value_of_goods", "")
    val_goods_fmt = format_indian_currency(val_goods) if str(val_goods).replace(".", "", 1).isdigit() else str(val_goods)

    totals_col_widths = [34 * mm, page_w - 110 * mm, 44 * mm, 32 * mm]
    totals_table = Table(
        [
            [
                Paragraph(f"<b>Amount in Words :</b> {escape(words)}", base),
                "",
                _p("Net Amount", bold),
                _p(format_indian_currency(net_amt) or "0", right_bold),
            ],
            [
                "",
                "",
                _p("Add: P & F Charges", small),
                _p(format_indian_currency(pf_amt) if pf_amt else "-", right),
            ],
            [
                "",
                "",
                _p("Add: Other Charges", small),
                _p(format_indian_currency(other_amt) if other_amt else "-", right),
            ],
            [
                "",
                "",
                _p("Gross Amt.Total", bold),
                _p(format_indian_currency(gross_amt) or "0", right_bold),
            ],
            [
                _p("EWB NO:", small_bold),
                _p(str(bill.get("ewb_no", "")), small),
                _p("Delivery Source:", small_bold),
                _p(str(bill.get("delivery_source", "")), small),
            ],
            [
                _p("VALID UP TO :", small_bold),
                _p(str(bill.get("valid_up_to", "")), small),
                "",
                "",
            ],
            [
                _p("VALUE OF GOODS Rs.:", small_bold),
                _p(val_goods_fmt, small_bold),
                "",
                "",
            ],
        ],
        colWidths=totals_col_widths,
    )
    totals_table.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 1.1, border_color),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, border_color),
                ("SPAN", (0, 0), (1, 3)),
                ("SPAN", (2, 4), (2, 6)),
                ("SPAN", (3, 4), (3, 6)),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("TOPPADDING", (0, 0), (-1, -1), 3.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 5),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )

    # 6. Bank Details & Signatory Block
    bank_col_w = page_w * 0.54
    sign_col_w = page_w - bank_col_w
    bank_lines = (
        f"<b>OUR BANK DETAILS</b><br/>"
        f"<b>NAME&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;:</b> {escape(bill.get('bank_name', 'SLV ROADLINES'))}<br/>"
        f"<b>A/C NO.&nbsp;:</b> {escape(bill.get('bank_account_no', '50200125710826'))}<br/>"
        f"<b>IFSC.&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;:</b> {escape(bill.get('bank_ifsc', 'HDFC0002736'))}<br/>"
        f"<b>BRANCH :</b> {escape(bill.get('bank_branch', 'DOBBASPET'))}"
    )
    sign_lines = (
        f"<b>For {escape(bill.get('company_name', 'SLV ROADLINES'))}</b><br/><br/><br/><br/>"
        f"<b>Proprietor/ Authorised Signatory</b>"
    )
    footer_table = Table(
        [
            [
                Paragraph(bank_lines, ParagraphStyle("BankP", parent=small, leading=13)),
                Paragraph(sign_lines, ParagraphStyle("SignP", parent=small, alignment=TA_CENTER, leading=13)),
            ],
            [
                _p(bill.get("jurisdiction_note", "Subject to Bangalore Jurisdiction"), small_bold),
                _p("", small),
            ],
        ],
        colWidths=[bank_col_w, sign_col_w],
    )
    footer_table.setStyle(
        TableStyle(
            [
                ("BOX", (0, 0), (-1, -1), 1.1, border_color),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, border_color),
                ("SPAN", (0, 1), (1, 1)),
                ("VALIGN", (0, 0), (0, 0), "TOP"),
                ("VALIGN", (1, 0), (1, 0), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )

    doc.build([header_table, meta_table, party_table, items_table, totals_table, footer_table])
    return buffer.getvalue()
