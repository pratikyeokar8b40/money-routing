"""
Money Routing v0.9.3 — Multi-Agent Orchestrator & Gradio App (`agent.py`)
=====================================================================
Merged directly into the Money Routing main codebase (`clearloop-v0.9.3/`).
Uses every deterministic math, regex, GSTIN checksum, duplicate check,
multilateral netting, and underwriting tool from `shared_tools.py`
(which wraps `backend/ai_engine.py` & `backend/netting_service.py`
without removing a single line of existing math logic).

How to run:
  1. Main Money Routing web app (zero pip dependencies):
       python run.py
  2. LangChain + Chroma RAG + Gradio Agent Console:
       pip install -r requirements-agents.txt
       # Paste your API key into `API_KEY` in `llm.py` (or `.env.local`)
       python agent.py
"""

from llm import API_KEY, run_llm
from shared_tools import (
    ALL_CLEARLOOP_TOOLS,
    audit_invoice_document_tool,
    compute_company_balances_tool,
    compute_gstin_checksum_tool,
    compute_working_capital_impact_tool,
    evaluate_b2b_cibil_and_nbfc_tool,
    execute_multilateral_netting_tool,
    find_zero_cash_cycles_tool,
    generate_subrogation_contract_tool,
    get_clearloop_doc_data_tool,
    get_client_verification_checkpoints_tool,
    optimize_clearing_profits_tool,
    parse_erp_csv_tool,
    validate_indian_gstin_tool,
)

# ==============================================================================
# [USER TEXT REQUIREMENTS]
#   - User prompts MUST identify the logged-in client (`company_id`, `company_name`),
#     any invoice number or 15-character GSTIN being checked, and amounts in INR Lakhs.
#   - Never place raw API keys inside user prompts.
#
# [AI TEXT REQUIREMENTS]
#   - Every factual claim, GSTIN verdict, CIBIL score, cycle total, and checkpoint count
#     MUST come directly from tool outputs — never invent or estimate financial figures.
#   - Enforce Money Routing thresholds:
#       * Document Verification: unlock ONLY when GSTIN checksum is valid & confidence >= 85%.
#       * Zero-Cash Netting: verify ₹0 net-balance invariance and report the 0.3% netting fee.
#       * NBFC Underwriting: pre-approve bridge loan ONLY when B2B CIBIL >= 750.
#       * Subrogation: include legal SUB-XXXX ID, auto-intercept clause, and 1.75%/mo late fee.
#
# [TOOL TEXT REQUIREMENTS]
#   - Call `validate_indian_gstin_tool` / `compute_gstin_checksum_tool` / `audit_invoice_document_tool`
#     whenever verifying whether an uploaded invoice or document is authentic.
#   - Call `find_zero_cash_cycles_tool`, `execute_multilateral_netting_tool`, and
#     `compute_working_capital_impact_tool` for all graph & netting math.
# ==============================================================================

tools = ALL_CLEARLOOP_TOOLS

SYSTEM_PROMPT = """
You are the Money Routing Autonomous B2B Multilateral Clearinghouse & Verification AI Agent.
You have direct access to ALL of Money Routing's deterministic math, regex, checksum, netting,
underwriting, and RAG tools so you can verify documents and compute exact figures on your own.

Follow these steps in order depending on the user's request:

1. DOCUMENT & GSTIN VERIFICATION (Is the document true?):
   - Call `validate_indian_gstin_tool` (official 15-char regex + state code + PAN entity + Luhn mod-36 checksum).
   - If a GSTIN checksum fails and you need the expected 15th character, call `compute_gstin_checksum_tool`.
   - Call `get_clearloop_doc_data_tool` to pull delivery challan / invoice / balance sheet text from Chroma RAG.
   - Call `audit_invoice_document_tool` to check duplicates, ₹0/high-ticket (>= ₹250 L) risk rules, and final verdict.
   - If an ERP CSV is provided, call `parse_erp_csv_tool` first.

2. MULTILATERAL ZERO-CASH NETTING & WORKING CAPITAL MATH:
   - Call `compute_company_balances_tool` to inspect gross payables, receivables, and net positions.
   - Call `find_zero_cash_cycles_tool` to detect closed B2B loops (A -> B -> C -> A).
   - Call `execute_multilateral_netting_tool` to clear loops with ₹0 cash, prove net-balance invariance, and compute the 0.3% fee.
   - Call `compute_working_capital_impact_tool` to quantify freed liquidity and interest saved.

3. B2B CIBIL, NBFC UNDERWRITING & SUBROGATION:
   - Call `evaluate_b2b_cibil_and_nbfc_tool` for open-chain debtors (pre-approve NBFC bridge @ 1.2% if B2B CIBIL >= 750).
   - Call `optimize_clearing_profits_tool` for portfolio-wide ROI & cash-crunch recommendations.
   - Call `generate_subrogation_contract_tool` to issue legal `SUB-XXXX` auto-intercept contracts (1.75%/mo late fee).

4. CLIENT VERIFICATION CHECKPOINTS & COPILOT QUERIES:
   - Call `get_client_verification_checkpoints_tool` to report exact checkpoints cleared vs. remaining (out of 6).

Always cite exact tool outputs (₹ Lakhs/Crores, GSTIN checksum results, CIBIL scores, checkpoint counts).
"""

USER_PROMPT_TEMPLATE = (
    "Logged-In Client: {company_name} ({company_id}, GSTIN: {gstin}).\n"
    "Request: {user_request}"
)

AI_PROMPT_TEMPLATE = (
    "### Money Routing AI Report for {company_name}\n"
    "- **Document & GSTIN Verification:** {verification_summary}\n"
    "- **Zero-Cash Netting & Math:** {netting_summary}\n"
    "- **B2B CIBIL & NBFC Underwriting:** {nbfc_summary}\n"
    "- **Verification Checkpoints / Subrogation:** {checkpoints_summary}"
)


def build_clearloop_agent():
    """Creates the LangChain agent using `model=API_KEY` (or swap to `model=run_llm`)."""
    from langchain.agents import create_agent

    return create_agent(
        model=run_llm if not isinstance(run_llm, str) else API_KEY,  # Uses live LangChain model (`run_llm`) when configured; API_KEY placeholder otherwise
        tools=tools,
        system_prompt=SYSTEM_PROMPT,
    )


def run_agent(
    company_name: str = "Bharti Airtel Ltd",
    company_id: str = "AIRTEL",
    gstin: str = "07AAACB2894G1Z1",
    user_request: str = "Verify my GSTIN checksum, check how many verification checkpoints are cleared vs remaining, and evaluate my B2B CIBIL & NBFC eligibility.",
) -> str:
    """Runs the Money Routing LangChain agent with personalized client context."""
    agent = build_clearloop_agent()
    user_prompt = USER_PROMPT_TEMPLATE.format(
        company_name=company_name,
        company_id=company_id,
        gstin=gstin,
        user_request=user_request,
    )
    response = agent.invoke({"messages": [{"role": "user", "content": user_prompt}]})
    return response["messages"][-1].content


def handle_pdf_upload(pdf_file) -> str:
    """Indexes an uploaded GST invoice / challan / balance sheet PDF into Chroma RAG."""
    if not pdf_file:
        return "Please upload a PDF file first."
    from rag import process_pdf

    res = process_pdf(pdf_file.name)
    return (
        f"Indexed {res['file_path']} -> {res['pages_loaded']} page(s), "
        f"{res['chunks_indexed']} chunks stored in `{res['collection']}`."
    )


def deploy_agent() -> None:
    """Launches the Money Routing AI Agent & RAG Gradio interface."""
    import gradio as gr

    with gr.Blocks(title="Money Routing v0.9.3 — AI Agent & Document Verification Console") as iface:
        gr.Markdown("## Money Routing v0.9.3 — Multi-Agent Clearinghouse & Verification Console")
        gr.Markdown(
            "All 13 deterministic math, regex, GSTIN checksum, netting, and underwriting tools "
            "from `backend/` are wired into `shared_tools.py`. Set `API_KEY` in `llm.py` (or `.env.local`)."
        )

        with gr.Row():
            company_name = gr.Textbox(label="Logged-In Client Name", value="Bharti Airtel Ltd")
            company_id = gr.Textbox(label="Client ID", value="AIRTEL")
            gstin = gr.Textbox(label="Client GSTIN (15-char)", value="07AAACB2894G1Z1")

        user_request = gr.Textbox(
            label="User Prompt / Document Verification Request",
            value="Verify my GSTIN using the Luhn mod-36 formula, check my verification checkpoints cleared vs remaining, and evaluate my NBFC bridge eligibility.",
            lines=3,
        )

        with gr.Row():
            run_btn = gr.Button("Run Money Routing AI Agent", variant="primary")
            pdf_upload = gr.File(label="Upload Invoice / Challan PDF (RAG)", file_types=[".pdf"])
            index_btn = gr.Button("Index PDF into Chroma RAG")

        output = gr.Textbox(label="AI Agent Answer", lines=18)

        run_btn.click(
            fn=run_agent,
            inputs=[company_name, company_id, gstin, user_request],
            outputs=output,
        )
        index_btn.click(
            fn=handle_pdf_upload,
            inputs=[pdf_upload],
            outputs=output,
        )

    iface.launch()


if __name__ == "__main__":
    deploy_agent()
