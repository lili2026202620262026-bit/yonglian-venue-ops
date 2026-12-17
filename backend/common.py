"""接口校验与照片存储。金额均按整数分入库。"""

import base64
import binascii
import re
from datetime import datetime
from decimal import Decimal


class Problem(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def now():
    return datetime.now().isoformat(sep=" ", timespec="seconds")


def field(body, key, label, limit=500, optional=False):
    value = body.get(key, "")
    if not isinstance(value, str) or "\0" in value:
        raise Problem(f"{label}格式有误")
    value = value.strip()
    if not value and not optional:
        raise Problem(f"请填写{label}")
    if len(value) > limit:
        raise Problem(f"{label}最多填写 {limit} 个字")
    return value


def positive(value, label, maximum=2**63 - 1):
    if type(value) is not int or not 1 <= value <= maximum:
        raise Problem(f"{label}应为 1 至 {maximum} 的整数" if maximum == 99999 else f"{label}无效")
    return value


def amount(value):
    if type(value) not in (int, float) or not 0 <= value <= 99_999_999.99:
        raise Problem("金额应在 0 至 99999999.99 元之间")
    cents = Decimal(str(value)) * 100
    if cents != int(cents):
        raise Problem("金额最多保留两位小数")
    return int(cents)


def timestamp(body, key, label):
    value = field(body, key, label, 19)
    if not re.fullmatch(r"\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d)?", value):
        raise Problem(f"{label}格式有误，请选择日期和时间")
    try:
        return datetime.fromisoformat(value).isoformat(sep=" ", timespec="seconds")
    except ValueError:
        raise Problem(f"{label}无效")


def photo(db, body, optional=False):
    data = body.get("photo")
    if not data:
        if optional:
            return None
        raise Problem("请上传现场照片")
    prefix = "data:image/jpeg;base64,"
    if not isinstance(data, str) or not data.startswith(prefix):
        raise Problem("仅支持 JPEG 图片")
    try:
        jpeg = base64.b64decode(data[len(prefix):], validate=True)
    except (ValueError, binascii.Error):
        raise Problem("图片编码无效")
    if len(jpeg) > 1024 * 1024:
        raise Problem("图片不能超过 1 MB", 413)
    if not (jpeg.startswith(b"\xff\xd8\xff") and b"\xff\xda" in jpeg and jpeg.endswith(b"\xff\xd9")):
        raise Problem("JPEG 图片无效或不完整")
    return db.execute("INSERT INTO photos(jpeg) VALUES(?)", (jpeg,)).lastrowid
