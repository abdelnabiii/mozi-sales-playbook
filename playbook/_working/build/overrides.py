# Blocks allowed to break across pages although they would fit on one, because keeping them whole
# leaves the page before them less than a quarter full. Numbers are data-n values (order in the document).
#   table 158: "The manager's day" schedule (chapter 10). Kept whole, it left the preceding page 20% full.
ALLOW_SPLIT = {"table": {158}, "pre": set()}

# Long tables that start on a fresh page so they run over two pages instead of three.
#   table 196: "Call and script terms" in the glossary (about 1.1 pages long).
BREAK_BEFORE = {196}
