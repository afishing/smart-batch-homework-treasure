"""Run with python -m unittest src.test.test_correction_scores. No API key needed."""
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import AsyncMock, Mock, patch

from fastapi import UploadFile

from src.api import routes


class CorrectionScores(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.history = []
        self.agent = Mock(last_details=[], correct=AsyncMock(return_value="批改完成"))
        self.enterContext(patch.multiple(
            routes, BASE_DIR=self.root, RECORDS_DIR=self.root,
            AGENT_AVAILABLE=True, homework_agent=self.agent,
            correction_history=self.history,
        ))
        self.enterContext(patch.object(routes.config, "UPLOAD_DIR", str(self.root)))

    async def correct(self):
        upload = UploadFile(file=io.BytesIO(b"image"), filename="test.jpg")
        return await routes.correct_homework(upload, exam_id=None)

    async def test_zero_and_positive_scores(self):
        for score in (0, 92):
            with self.subTest(score=score):
                self.agent.last_score = score
                result = await self.correct()
                self.assertEqual(result.score, score)
                self.assertFalse(result.is_example)
                self.assertEqual(self.history[0].score, score)
                self.assertIn(f"总分 {score} 分", self.history[0].summary)
                record = (self.root / result.record_path).read_text(encoding="utf-8")
                self.assertIn(f"**{score} / 100**", record)

    async def test_missing_score(self):
        self.agent.last_score = None
        result = await self.correct()
        self.assertIsNone(result.score)
        self.assertIsNone(self.history[0].score)
        self.assertIn("未识别到总分", self.history[0].summary)
        record = (self.root / result.record_path).read_text(encoding="utf-8")
        self.assertNotIn("- 总分", record)

    async def test_unavailable_agent(self):
        with patch.object(routes, "AGENT_AVAILABLE", False):
            result = await self.correct()
        self.assertIsNone(result.score)
        self.assertIn("示例", result.result)
        self.assertTrue(result.is_example)
        self.assertFalse(self.history)
        self.assertFalse(list(self.root.glob("*.md")))

    async def test_failed_request(self):
        self.agent.correct.side_effect = RuntimeError("offline")
        result = await self.correct()
        self.assertIsNone(result.score)
        self.assertIn("示例", result.result)
        self.assertTrue(result.is_example)
        self.assertFalse(self.history)
        self.assertIsNone(result.record_path)

    async def test_empty_model_output(self):
        self.agent.correct.return_value = "   "
        result = await self.correct()
        self.assertTrue(result.is_example)
        self.assertIsNone(result.score)
        self.assertFalse(self.history)
