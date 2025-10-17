from fastapi import FastAPI, APIRouter, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List
import uuid
from datetime import datetime, timezone
import httpx


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# WhatsApp gateway config (URL must come from env; do NOT hardcode)
WA_GATEWAY_URL = os.environ.get('WA_GATEWAY_URL', 'http://127.0.0.1:3001')
WA_GATEWAY_API_KEY = os.environ.get('WA_GATEWAY_API_KEY', 'change-me-strong')

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


# Define Models
class StatusCheck(BaseModel):
    model_config = ConfigDict(extra="ignore")  # Ignore MongoDB's _id field
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_name: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class StatusCheckCreate(BaseModel):
    client_name: str


# WhatsApp models
class SendMessageRequest(BaseModel):
    to: str
    message: str


# Add your routes to the router instead of directly to app
@api_router.get("/")
async def root():
    return {"message": "Hello World"}

@api_router.post("/status", response_model=StatusCheck)
async def create_status_check(input: StatusCheckCreate):
    status_dict = input.model_dump()
    status_obj = StatusCheck(**status_dict)
    
    # Convert to dict and serialize datetime to ISO string for MongoDB
    doc = status_obj.model_dump()
    doc['timestamp'] = doc['timestamp'].isoformat()
    
    _ = await db.status_checks.insert_one(doc)
    return status_obj

@api_router.get("/status", response_model=List[StatusCheck])
async def get_status_checks():
    # Exclude MongoDB's _id field from the query results
    status_checks = await db.status_checks.find({}, {"_id": 0}).to_list(1000)
    
    # Convert ISO string timestamps back to datetime objects
    for check in status_checks:
        if isinstance(check['timestamp'], str):
            check['timestamp'] = datetime.fromisoformat(check['timestamp'])
    
    return status_checks


# ---- WhatsApp Gateway Proxy Endpoints ----
async def wa_client() -> httpx.AsyncClient:
    headers = {"x-api-key": WA_GATEWAY_API_KEY}
    return httpx.AsyncClient(base_url=WA_GATEWAY_URL, headers=headers, timeout=10)


@api_router.get("/wa/status")
async def wa_status():
    try:
        async with await wa_client() as c:
            r = await c.get("/status")
            r.raise_for_status()
            return r.json()
    except httpx.HTTPError as e:
        logging.exception("WA status error")
        raise HTTPException(status_code=502, detail=f"WA Gateway status error: {e}")


@api_router.get("/wa/qr")
async def wa_qr():
    try:
        async with await wa_client() as c:
            r = await c.get("/qr")
            r.raise_for_status()
            return r.json()
    except httpx.HTTPError as e:
        logging.exception("WA qr error")
        raise HTTPException(status_code=502, detail=f"WA Gateway QR error: {e}")


@api_router.post("/wa/send")
async def wa_send(input: SendMessageRequest):
    try:
        async with await wa_client() as c:
            r = await c.post("/send", json=input.model_dump())
            r.raise_for_status()
            return r.json()
    except httpx.HTTPStatusError as e:
        # surface gateway error
        return HTTPException(status_code=e.response.status_code, detail=e.response.text)
    except httpx.HTTPError as e:
        logging.exception("WA send error")
        raise HTTPException(status_code=502, detail=f"WA Gateway send error: {e}")


# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
