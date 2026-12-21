"""Build the portable harness and readable project skills from the same sources."""
import pprint
import runpy
from pathlib import Path

ROOT = Path(__file__).resolve().parent
src = ROOT / "src"
runtime = runpy.run_path(str(src / "desrid_design.py"))
code = (src / "desrid_design.py").read_text(encoding="utf-8")
code = (code[:code.index("# Studio module (inlined")] +
        (src / "studio.py").read_text(encoding="utf-8") + "\n" +
        code[code.index("# End studio module"):])
start = code.index("# The portable build")
end = code.index("GROUPS = DATA")
payload = pprint.pformat(runtime["DATA"], width=110, sort_dicts=False)
embedded = "DATA = " + payload + "\nPROBE = " + repr(runtime["PROBE"]) + "\n"
(ROOT / "desrid_design.py").write_bytes((code[:start] + embedded + code[end:]).encode("utf-8"))
for rel, content in runtime["skill_files"]().items():
    target = ROOT / "skills" / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes((content.rstrip("\n") + "\n").encode("utf-8"))

# A single reference for design chats and teams working without the CLI.
data = runtime["DATA"]
guide = [
    "# Desrid Design Harness · Настольное руководство",
    "Приложи этот файл к брифу и попроси применить Desrid Design Harness. Начни с близкого профиля. Для отдельной правки открой только нужную карточку. Для нового продукта доведи первый характерный фрагмент до размера показа, затем проверь его и продолжай работу.",
    data["workflow"],
    data["studio"],
    "## Работа с правками",
    data["revision"],
    data["policy"],
    "## Маршруты по типу задачи",
]
for profile, (name, question, sample, _) in data["profiles"].items():
    cards = ", ".join(data["atoms"][key]["title"] for key in runtime["pick"](profile, "new", []))
    guide += [f"### {name}", f"{question} {data['first_pass'][profile]} {sample}", f"Карточки: {cards}."]
guide.append("## Среды использования")
guide.extend(f"**{title}**. {challenge}" for title, challenge in data["environments"].values())
for group, (_, title, description, handoff) in data["groups"].items():
    guide += [f"## {title}", description]
    for key, item in data["atoms"].items():
        if item["group"] == group:
            guide.append(runtime["card"](key).strip().replace("# ", "### ", 1))
            if key == "calibrate":
                guide.append("Три обезличенные реконструкции явных правок для обучения: (1) центр переключателя зависел от высоты абзаца — после правки привязан к оси маркеров; (2) надзаголовок и пояснение дублировали «Фильтры» — после удаления видны та же метка и выбор; (3) двойной контур при наведении — после правки меняется заливка, фокус при Tab остаётся видимым. Новые предпочтения добавляй только с указанием конкретного выбора и области применения.")
    guide.append(handoff)
guide.append(runtime["casebook"](runtime["decisions"]()))
guide.append(data["team_guide"].replace("# Работа дизайнера", "## Работа дизайнера", 1))
guide.append(data["content_guide"].replace("# Проверка содержания", "## Проверка содержания", 1))
guide.append(data["sources"].replace("# Исследование", "## Исследование", 1))
guide.append(runtime["stress_cases"]())
(ROOT / "Desrid-Design-Guide.md").write_bytes(("\n\n".join(guide) + "\n").encode("utf-8"))
(ROOT / "Desrid-Design-Research.md").write_bytes((src / "research.md").read_bytes())
