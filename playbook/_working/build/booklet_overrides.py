# Page-break exceptions for the booklets, found with the page checker.
# Booklet 4, table 42 (first glossary table): kept whole, it left the glossary's opening page 22% full.
OVERRIDES = {4: {"allow_split": {"table": {42}, "pre": set()}, "break_before": set()}}
