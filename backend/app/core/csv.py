"""CSV 输出安全：防公式注入、防换行破坏列结构。"""

FORMULA_PREFIXES = ("=", "+", "-", "@")


def csv_cell(value: str) -> str:
    """把单元格转成安全文本。

    Excel/Numbers 打开 CSV 时会把 `= + - @` 开头的单元格当公式执行；攻击者可用前导
    空格/TAB 绕过首字符检查（`\\t=cmd` 仍被识别为公式），所以先去掉前导空白再判断，
    命中时在原始文本前加单引号，保留用户看到的原文。
    """
    text = value.replace("\r", " ").replace("\n", " ")
    if text.lstrip(" \t").startswith(FORMULA_PREFIXES):
        return "'" + text
    return text
