from nemu_engines import analyze
r = analyze("Print the geography assignment tonight. Submit the geography assignment tomorrow. Remember that the library closes at 9.")
assert r["majorSubject"] == "assignment"
assert len(r["tasks"]) == 1
assert any("library" in x.lower() for x in r["tasks"][0]["constraints"])
print("Python tests passed")
