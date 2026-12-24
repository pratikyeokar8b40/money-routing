"""
Money Routing — Invoice, Delivery Challan & Balance Sheet RAG Pipeline (`rag.py`)
=============================================================================
Indexes uploaded B2B PDFs (GST invoices, delivery challans, e-Way bills,
corporate balance sheets, and subrogation contracts) into a local Chroma
vector store so Money Routing AI agents can retrieve grounded evidence.
"""

from llm import API_KEY, run_llm

from langchain_chroma import Chroma
from langchain_community.document_loaders import PyPDFLoader
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter

try:
    from langchain.chains import RetrievalQA
except ImportError:
    from langchain_classic.chains import RetrievalQA


# Embeddings model for Money Routing B2B financial documents
embeddings = HuggingFaceEmbeddings(
    model_name="sentence-transformers/all-MiniLM-L6-v2"
)

vector_store = Chroma(
    embedding_function=embeddings,
    persist_directory="./vector_db",
    collection_name="clearloop_docs_collection",
)


def process_pdf(file_path: str = "sample_invoice.pdf") -> dict:
    """
    Loads a Money Routing B2B PDF (GST invoice, delivery challan, or balance sheet),
    splits it into overlapping 500-char chunks, and stores them in `./vector_db`.
    """
    loader = PyPDFLoader(file_path)
    pages = loader.load()

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=500,
        chunk_overlap=100,
    )
    chunks = splitter.split_documents(pages)
    vector_store.add_documents(chunks)

    return {
        "file_path": file_path,
        "pages_loaded": len(pages),
        "chunks_indexed": len(chunks),
        "collection": "clearloop_docs_collection",
    }


def retrieve_clearloop_docs(query: str, k: int = 3) -> list[str]:
    """
    Retrieves the top-k relevant document chunks from Chroma for a given
    invoice number, GSTIN, challan reference, or company financial query.
    """
    retriever = vector_store.as_retriever(search_kwargs={"k": k})
    docs = retriever.invoke(query)
    return [d.page_content for d in docs]


def ask_query(query: str) -> dict:
    """
    Runs a RetrievalQA chain over the indexed Money Routing financial documents
    using `run_llm` (configured with `API_KEY` in `llm.py`).
    """
    retriever = vector_store.as_retriever(search_kwargs={"k": 3})
    chain = RetrievalQA.from_chain_type(
        llm=run_llm,
        retriever=retriever,
    )
    return chain.invoke({"query": query, "model": API_KEY})


if __name__ == "__main__":
    print("Money Routing RAG module ready (collection: clearloop_docs_collection).")
