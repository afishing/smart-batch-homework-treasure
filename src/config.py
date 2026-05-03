import os
from dotenv import load_dotenv

load_dotenv()

class Config:
    # 模型配置 - 暂用占位符
    MODEL_API_KEY = os.getenv("MODEL_API_KEY", "your-api-key-here")
    MODEL_NAME = os.getenv("MODEL_NAME", "your-model-name")
    MODEL_BASE_URL = os.getenv("MODEL_BASE_URL", "https://your-api-url/v1")
    
    # 应用配置
    HOST = os.getenv("HOST", "0.0.0.0")
    PORT = int(os.getenv("PORT", 8000))
    DEBUG = os.getenv("DEBUG", "False").lower() == "true"
    
    # OCR 配置
    OCR_ENABLED = os.getenv("OCR_ENABLED", "True").lower() == "true"

    # 文件上传配置
    UPLOAD_DIR = "uploads"
    MAX_FILE_SIZE = 10 * 1024 * 1024  # 10MB
    ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp"}

config = Config()
