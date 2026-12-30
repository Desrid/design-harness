"""Exercise the distribution, routing, cross-skill links and safe local install."""
import json
import os
import re
import runpy
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORTABLE = ROOT / "desrid_design.py"


def call(script, *args, ok=True, cwd=None):
    if cwd is None and args[:1] == ("start",):
        cwd = script.parent  # Test the isolated install without the developer's private ratings.
    result = subprocess.run([sys.executable, str(script), *map(str, args)], cwd=cwd,
                            env={**os.environ, "PYTHONIOENCODING": "utf-8"},
                            capture_output=True, encoding="utf-8")
    if (result.returncode == 0) != ok:
        raise AssertionError(f"{args}: {result.stderr or result.stdout}")
    return result.stdout if ok else result.stderr


def verify():
    stress = ROOT / "examples" / "stress55"
    if (stress / "Stress-18.html").exists():
        gallery = (stress / "Stress-18.html").read_text(encoding="utf8")
        payload = re.search(r'<script id="data"[^>]*>(.*?)</script>', gallery, re.S)
        assert payload
        projects = json.loads(payload[1])
        assert len(projects) == 6
        native = re.compile(r"""<(?:select\b|input\b[^>]*\s(?:list\s*=|type\s*=\s*['"]?(?:date|datetime-local|time|month|week|number|color|search)\b)|(?:audio|video)\b[^>]*\scontrols\b|(?:progress|meter)\b)""", re.I)
        assert not native.search(gallery)
        for project in projects:
            assert len(project["pages"]) == 3
            for variant, page in zip("ABC", project["pages"]):
                filepath = stress / "tested" / (project["id"] + "-" + variant + ".html")
                assert not native.search(page) and page == filepath.read_text(encoding="utf8"), filepath

    src = runpy.run_path(str(ROOT / "src" / "desrid_design.py"))
    portable = runpy.run_path(str(PORTABLE))
    assert src["skill_files"]() == portable["skill_files"]()
    all_files = portable["expected_tree"](portable["skill_files"]())
    assert len(all_files) == 6
    for name, files in all_files.items():
        assert portable["identical"](ROOT / "skills" / name, files), name
        main = (ROOT / "skills" / name / "SKILL.md").read_text(encoding="utf-8")
        assert main.startswith(f"---\nname: {name}\n")
        for link in re.findall(r"\]\(([^)]+)\)", main):
            dest = (ROOT / "skills" / name / link.split("#",1)[0]).resolve(strict=True)
            assert ROOT / "skills" in dest.parents, link
    directory = ROOT/"skills"/"desrid-design"/"references"
    routes = (directory/"routes.md").read_text(encoding="utf-8")
    first_pass = portable["DATA"]["first_pass"]
    assert set(first_pass) == set(portable["PROFILES"])
    assert len(set(first_pass.values())) == len(first_pass)
    for line in first_pass.values():
        assert line in (directory.parent/"SKILL.md").read_text(encoding="utf-8")
        assert line in (ROOT/"Desrid-Design-Guide.md").read_text(encoding="utf-8")
    for link in re.findall(r"\]\(([^)]+)\)", routes):
        assert ROOT/"skills" in (directory/link).resolve(strict=True).parents
    for profile, (title, _, _, _) in portable["PROFILES"].items():
        section = routes.split("## "+title+"\n",1)[1].split("\n## ",1)[0]
        for key in portable["pick"](profile,"new",[]):
            assert portable["atom_path"](key) in section

    with tempfile.TemporaryDirectory() as work:
        folder = Path(work)
        isolated = folder / "desrid_design.py"
        isolated.write_bytes(PORTABLE.read_bytes())
        assert "Типографика".upper() in call(isolated, "list", cwd=folder)
        for key in portable["ATOMS"]:
            assert "**Проверка**" in call(isolated, "show", key)
        for profile in portable["PROFILES"]:
            prompt = ("start", "Проверка", "--mode", "new", "--profile", profile)
            assert call(isolated,*prompt).count(first_pass[profile]) == 1
            assert first_pass[profile] not in call(isolated,*prompt,"--checks")
            assert first_pass[profile] in json.loads(call(isolated,*prompt,"--json"))["notes"]
            for mode in ("new", "extend", "redesign", "audit", "handoff", "spec"):
                out = call(isolated, "plan", profile, "--mode", mode, "--full")
                assert "Материал для проверки" in out and "Проверка" in out
        for profile in portable["PROFILES"]:
            for env, (title, challenge) in portable["DATA"]["environments"].items():
                assert challenge in portable["plan"](profile, "new", [], False, [env])
        assert "Киоск" in call(isolated, "plan", "commerce", "--env", "kiosk", "phone")
        for key in ("calibrate","sequence","existing-system","render-review","stress","art-study","commerce","editor","mobile-system","locale"):
            assert key in portable["ATOMS"]
        assert "getBoundingClientRect" in call(isolated, "measure")
        snap = {"viewport":[1280,600],"dpr":1,"boxes":{"button":{"top":20,"right":40,"centerY":30},"steps":{"left":52,"centerY":30}}}
        rows = json.loads(call(isolated, "cases", "--json"))
        assert rows == src["decisions"]() and len(rows) == 32
        assert {"focus-after-filter","pending-time","shared-resource","edit-boundary",
                "live-tokens","return-to-row","unit-step"} <= {r["id"] for r in rows}
        assert {r["origin"] for r in rows} == {"правка", "замер", "проект", "гипотеза", "выбор"}
        assert json.loads(call(isolated, "cases", "--origin", "правка", "--card", "spacing", "--json")) == [
            r for r in rows if r["origin"] == "правка" and r["card"] == "spacing"]
        def examples(brief, *args):
            return json.loads(call(isolated, "start", brief, "--json", *args))["examples"]
        assert not examples("маркер") and not examples("новая задача")
        for brief,case in [
                ("Покажи цель тренировки и оставшиеся минуты", "practice"),
                ("При бронировании перенеси время", "booking"),
                ("Список заказов с просроченными сроками", "order-list"),
                ("Сравнение подписок на месяц", "subscription"),
                ("Счётчик выбранных вариантов голосования", "vote-counter"),
                ("Создай афишу камерного показа", "poster-rejection")]:
            assert case in {r["id"] for r in examples(brief)}, brief
        assert not examples("Исправь отступ на афише кинопоказа")
        for brief in ("Бронирование зала с сохранением выбора", "Выбор подписки с сохранением тарифа"):
            assert "vote-counter" not in {r["id"] for r in examples(brief)}
        orders = json.loads(call(isolated, "start", "Создай список заказов и добавь фильтр", "--json"))
        assert orders["profile"] == "dashboard" and orders["mode"] == "new"
        assert not examples("Покажи цель тренировки", "--without-examples")
        poster = "Создай афишу кинопоказа"
        full = json.loads(call(isolated, "start", poster, "--json"))
        control = json.loads(call(isolated, "start", poster, "--without-examples", "--json"))
        assert full["profile"] == "editorial" and "visual-proof" in full["cards"]
        assert full["examples"] and dict(full, examples=[]) == control
        assert "Попробуй композицию" not in call(isolated, "start", poster)
        assert "Попробуй композицию" in call(isolated, "start", poster, "--checks")
        for flag in ("new","redesign"):
            prompt = ("start", "Список заказов с просроченными сроками", "--mode", flag)
            early=call(isolated,*prompt)
            late=call(isolated,*prompt,"--checks")
            assert "гипотеза" not in early and "гипотеза" in late
            assert "--checks" in early and "Полный маршрут" in late
            assert not json.loads(call(isolated,*prompt,"--checks","--without-examples","--json"))["examples"]
        explicit = call(isolated,"start","Создай экран","--focus","icons","--scope","Поиск","--keep","Марка","--reference","Исходник")
        assert all(w in explicit for w in ("Поиск","Марка","Исходник",portable["ATOMS"]["icons"]["check"]))
        assert any(r["id"] == "axis" and r["boundary"] for r in examples("Ось переключателя и текст"))
        assert len(examples(" ".join(s for r in rows for s in r["topic"] + r["context"]))) == 2
        local = folder / "private cases.json"
        sample = dict(rows[0], id="local-test", topic=["ёж"], context=["афиш"], title="private-example-test")
        local.write_text(json.dumps([sample]), encoding="utf-8-sig")
        assert examples("Ежик на афише", "--cases", local) == [sample]
        assert not examples("Ежик на афише") and "private-example-test" not in str(portable["skill_files"]())
        for invalid in ([rows[0]], [sample, sample], [dict(sample, topic=[""])], [dict(sample, boundary="")], []):
            local.write_text(json.dumps(invalid), encoding="utf-8")
            call(isolated, "cases", "--cases", local, ok=False)
        scale = json.loads(call(isolated, "scale"))
        assert scale[:10] == [0, 2, 4, 6, 10, 16, 26, 42, 68, 110]
        for base in (2, 15, 16, 20, 4096):
            sizes = json.loads(call(isolated, "scale", "--base", base))
            assert sizes == sorted(set(sizes)) and all(type(n) is int and n % 2 == 0 for n in sizes)
        call(isolated, "scale", "--base", "15.5", ok=False)
        call(isolated, "scale", "--base", 0, ok=False)
        for profile in portable["PROFILES"]:
            assert portable["pick"](profile, "new", [])[:4] == ["copy", "type", "scale", "spacing"]
        assert portable["pick"]("widget", "fix", ["spacing"]) == ["spacing"]
        assert portable["pick"]("product","handoff",[])[:5] == [
            "handoff","figma-map","component-map","state-contract","delivery-qa"]
        assert "asset-handoff" in portable["pick"]("brand","handoff",[])
        html = portable["pick"]("product","handoff",["html-map"])
        assert "figma-map" not in html and html.count("html-map")==1
        assert "figma-map" not in portable["pick"]("deck","handoff",[])
        for key in ("team.md","handoff.py"):
            assert (ROOT/"src"/key).read_bytes() == all_files["desrid-design"]["references/"+key]
        for profile in ("service", "editorial", "dashboard", "widget", "product", "commerce", "editor"):
            for mode in ("new", "audit", "redesign"):
                assert portable["pick"](profile, mode, []).count("anti-slop") == 1
        for profile in ("brand", "deck", "series", "mobile", "localization"):
            assert "anti-slop" not in portable["pick"](profile, "new", [])
        assert "anti-slop" in portable["pick"]("localization", "audit", ["anti-slop"])
        assert "scan.cjs" in (ROOT / "skills/desrid-design/SKILL.md").read_text(encoding="utf-8")
        assert (ROOT / "src/scan.cjs").read_bytes() == all_files["desrid-design"]["references/scan.cjs"]
        assert "--before" in call(isolated, "scan", "--help")
        assert "--spacing" in call(isolated, "scan", "--help")
        assert "--layers" in call(isolated, "scan", "--help")
        for flag in ("--brief","--steps","--mobile","--touch-min","--protect"):
            assert flag in call(isolated, "scan", "--help")
        assert (ROOT / "src/interaction.cjs").read_bytes() == all_files["desrid-design"]["references/interaction.cjs"]
        assert (ROOT / "src/content.cjs").read_bytes() == all_files["desrid-design"]["references/content.cjs"]
        assert (ROOT / "src/layers.cjs").read_bytes() == all_files["desrid-design"]["references/layers.cjs"]
        for mode in ("audit", "new", "redesign", "extend", "handoff"):
            assert {"scroll", "overlays"} <= set(portable["pick"]("commerce",mode,[]))
        assert (ROOT / "src/spacing.cjs").read_bytes() == all_files["desrid-design"]["references/spacing.cjs"]
        for mode in ("audit", "new", "redesign", "extend"):
            assert {"spacing", "scale", "visual-proof"} <= set(portable["pick"]("commerce",mode,[]))
        assert "inkPx" in call(isolated, "show", "render-review")
        first, second = folder / "first.json", folder / "second.json"
        first.write_text(json.dumps(snap),encoding="utf-8")
        second.write_text(json.dumps(snap),encoding="utf-8")
        assert all(r["passed"] for r in json.loads(call(isolated, "compare", first, second, "--stable","button.top","--align-y","button","steps","--gap-x","button","steps",12)))
        snap["boxes"]["button"]["top"] += 4
        second.write_text(json.dumps(snap),encoding="utf-8")
        call(isolated,"compare",first,second,"--stable","button.top",ok=False)
        call(isolated,"compare",first,second,"--stable","missing.x",ok=False)
        snap["viewport"] = [900,600]
        second.write_text(json.dumps(snap),encoding="utf-8")
        call(isolated,"compare",first,second,"--stable","button.top",ok=False)
        single = call(isolated, "plan", "dashboard", "--mode", "fix", "--focus", "scroll", "--full")
        revision = portable["DATA"]["revision"]
        assert revision in single
        assert revision in (ROOT / "skills/desrid-design/SKILL.md").read_text(encoding="utf-8")
        assert revision in (ROOT / "Desrid-Design-Guide.md").read_text(encoding="utf-8")
        assert revision not in call(isolated, "plan", "dashboard", "--mode", "new")
        assert single.count("**Проверка**") == 1 and "PageDown" in single and "###" not in single
        assert "--focus" in call(isolated, "plan", "product", "--mode", "fix", ok=False)
        call(isolated, "show", "unknown", ok=False)
        assert call(isolated, "sources").startswith("# Исследование")
        assert "Golos+Text:wght@400;600&amp;display=swap" in call(isolated, "font", "Golos Text", "--weights", 600, 400, 400)
        call(isolated, "font", "Golos Text", "--weights", 1100, ok=False)
        call(isolated, "font", "</style>", ok=False)
        for key in ("possibleTextIcons", "possibleSvgIssues", "possibleDoubleRings", "brokenImages",
                    "possibleClippedText", "possibleDetachedHeadings", "possibleCompetingActions",
                    "possibleNestedPanels", "possibleRepeatedEyebrows", "possibleDuplicateCopy",
                    "possibleMarkupLeak", "possiblePlaceholderCopy", "possibleGenericHeadings","possibleRepeatedGrids"):
            assert key in portable["PROBE"]
        for name, files in all_files.items():
            main=files["SKILL.md"].decode("utf-8")
            assert main.count(portable["DATA"]["policy"]) == int(name=="desrid-design")
            if name!="desrid-design":
                assert "../desrid-design/SKILL.md#обязательные-правила-интерфейса" in main
        assert portable["DATA"]["policy"] in single
        assert "horizontalOverflow" in call(isolated, "probe")
        project = folder / "Проект с пробелами"
        project.mkdir()
        (project / "AGENTS.md").write_bytes(b"existing project instructions")
        call(isolated, "install", project, "--agent", "both")
        for base in portable["paths_for"](project, "both"):
            for name, files in all_files.items():
                assert portable["identical"](base / name, files)
        assert "уже подключена" in call(isolated, "install", project, "--agent", "both")
        edited = project / ".claude" / "skills" / "desrid-interaction" / "SKILL.md"
        edited.write_bytes(b"local edit")
        # Simulate incomplete installation and a conflicting folder in the other agent.
        from shutil import rmtree
        missing = project / ".agents" / "skills" / "desrid-art-direction"
        rmtree(missing)
        call(isolated, "install", project, "--agent", "both", ok=False)
        assert edited.read_bytes() == b"local edit" and not missing.exists()
        call(isolated, "install", project)
        assert missing.is_dir()
        assert (project / "AGENTS.md").read_bytes() == b"existing project instructions"
    guide = (ROOT / "Desrid-Design-Guide.md").read_text(encoding="utf-8")
    assert all(("### " + item["title"]) in guide for item in portable["ATOMS"].values())
    bundled = str(portable["skill_files"]()).casefold()
    for private_name in ("ФЦК", "MAGECATS", "Ланы", "Кордон AI", "NeuroXpert", "WP-marketing", "Сигнале", "MD Reader", "Автодор"):
        assert not re.search(r"(?<!\w)" + re.escape(private_name.casefold()) + r"(?!\w)", bundled), private_name
    runpy.run_path(str(ROOT / "tests" / "handoff.py"))["verify"]()
    runpy.run_path(str(ROOT / "tests" / "trace.py"))["verify"]()
    runpy.run_path(str(ROOT / "tests" / "round37.py"))["verify"]()
    runpy.run_path(str(ROOT / "tests" / "visual38.py"))["verify"]()
    runpy.run_path(str(ROOT / "tests" / "score40.py"))["verify"]()
    runpy.run_path(str(ROOT / "tests" / "studio.py"))["verify"]()
    runpy.run_path(str(ROOT / "tests" / "directions.py"))["verify"]()
    runpy.run_path(str(ROOT / "tests" / "benchmark.py"))["verify"]()
    runpy.run_path(str(ROOT / "tests" / "benchmark.py"))["verify"](modern=True)
    runpy.run_path(str(ROOT / "tests" / "acceptance.py"))["verify"]()
    runpy.run_path(str(ROOT / "tests" / "six.py"))["verify"]()
    print("OK: routes, policies, catalog privacy, CSS2, portable build, links, both installers and recovery.")


if __name__ == "__main__":
    verify()
