"""Exercise the distribution, routing, cross-skill links and safe local install."""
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
    result = subprocess.run([sys.executable, str(script), *map(str, args)], cwd=cwd,
                            env={**os.environ, "PYTHONIOENCODING": "utf-8"},
                            capture_output=True, encoding="utf-8")
    if (result.returncode == 0) != ok:
        raise AssertionError(f"{args}: {result.stderr or result.stdout}")
    return result.stdout if ok else result.stderr


def verify():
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
            dest = (ROOT / "skills" / name / link).resolve(strict=True)
            assert ROOT / "skills" in dest.parents, link

    with tempfile.TemporaryDirectory() as work:
        folder = Path(work)
        isolated = folder / "desrid_design.py"
        isolated.write_bytes(PORTABLE.read_bytes())
        assert "Типографика".upper() in call(isolated, "list", cwd=folder)
        for key in portable["ATOMS"]:
            assert "**Проверка**" in call(isolated, "show", key)
        for profile in portable["PROFILES"]:
            for mode in ("new", "extend", "redesign", "audit"):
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
        import json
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
        for key in ("possibleTextIcons", "possibleSvgIssues", "possibleDoubleRings"):
            assert key in portable["PROBE"]
        for name, files in all_files.items():
            assert portable["DATA"]["policy"] in files["SKILL.md"].decode("utf-8")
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
    print("OK: routes, policies, catalog privacy, CSS2, portable build, links, both installers and recovery.")


if __name__ == "__main__":
    verify()
