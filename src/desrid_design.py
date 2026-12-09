"""Desrid Design Harness. Offline design routing and project-scoped skill installer."""
import argparse
import html
import json
import math
import re
import sys
import tempfile
from pathlib import Path
from urllib.parse import quote_plus

# The portable build replaces this loader with the same embedded catalog.
def resources():
    here = Path(__file__).resolve().parent
    catalog = json.loads((here / "catalog.json").read_text(encoding="utf-8"))
    catalog["sources"] = (here / "research.md").read_text(encoding="utf-8")
    catalog["measure"] = (here / "measure.js").read_text(encoding="utf-8")
    catalog["training"] = (here / "training.html").read_text(encoding="utf-8")
    return catalog, (here / "probe.js").read_text(encoding="utf-8")


DATA, PROBE = resources()
GROUPS = DATA["groups"]
ATOMS = DATA["atoms"]
PROFILES = DATA["profiles"]
MODES = DATA["modes"]
ROOT_SKILL = "desrid-design"


def unique(items):
    return list(dict.fromkeys(items))


def size_scale(base=16):
    if not 2 <= base <= 4096:
        raise ValueError("База должна быть целым числом от 2 до 4096.")
    phi = (1 + math.sqrt(5)) / 2
    sizes = {0}
    for step in range(-16, 11):
        raw = base * phi ** step
        sizes.add(2 * math.floor((raw + 1) / 2))
    return sorted(sizes)


def card(key):
    item = ATOMS[key]
    steps = "\n".join(f"{i}. {s}" for i, s in enumerate(item["steps"], 1))
    if key == "scale":
        steps += "\n\nШкала при базе 16 px: " + ", ".join(map(str, size_scale())) + " px."
    return f"# {item['title']}\n\n{item['when']}\n\n{steps}\n\n**Принцип**\n\n{item['principle']}\n\n**Проверка**\n\n{item['check']}\n"


def font_embed(family, weights):
    family = " ".join(family.split())
    if not re.fullmatch(r"[\w][\w -]{0,89}", family):
        raise ValueError("Введите имя семейства Google Fonts.")
    if any(w < 1 or w > 1000 for w in weights):
        raise ValueError("Вес должен быть в диапазоне 1–1000 и поддерживаться семейством.")
    values = ";".join(str(w) for w in sorted(set(weights)))
    url = f"https://fonts.googleapis.com/css2?family={quote_plus(family)}:wght@{values}&display=swap"
    return (f'<link rel="stylesheet" href="{html.escape(url)}">\n'
            f'<style>:root {{ --font-requested: "{family}", sans-serif; }}</style>')


def atom_path(key):
    folder = GROUPS[ATOMS[key]["group"]][0]
    return f"{folder}/references/{key}.md"


def stress_cases(kinds=()):
    parts = ["# Наборы для проверки содержимого"]
    for kind in (kinds or DATA["stress_cases"]):
        parts.append(f"## {kind}")
        for sample, expected in DATA["stress_cases"][kind]:
            parts.append(f"- Вход: {sample}. Проверка: {expected}")
    return "\n\n".join(parts)


def pick(profile, mode, focus):
    if mode == "fix":
        if not focus:
            raise ValueError("Для точечной правки укажите хотя бы одну карточку через --focus.")
        return unique(focus)
    extra = {"new": ["copy", "type", "scale", "spacing"], "redesign": ["fidelity", "existing-system"], "extend": ["existing-system","components"], "audit": ["critique","render-review"]}.get(mode, [])
    if profile in ("brand", "series", "deck") and mode == "extend":
        extra = ["fidelity"]
    return unique(extra + PROFILES[profile][3].split() + focus)


MODE_ACTION = {
    "new": "Собери первый репрезентативный фрагмент на настоящем содержании. Осмотри его до тиражирования.",
    "redesign": "Сними исходный экран и текстовый слепок. Уточни разрешённое изменение. Проверь один пилот до распространения.",
    "extend": "Найди ближайший существующий сценарий, проверь вход и возврат. Наследуй компоненты, геометрию и контентные соглашения.",
    "fix": DATA["revision"],
    "audit": "Собери наблюдения на существующем результате. Укажи экран, состояние, приоритет и способ повторной проверки."
}


def plan(profile, mode, focus, full, environments=()):
    name, question, sample, _ = PROFILES[profile]
    selected = pick(profile, mode, focus)
    parts = [f"# {name} · {MODES[mode]}", MODE_ACTION[mode], DATA["policy"]]
    for key in unique(environments):
        title, challenge = DATA["environments"][key]
        parts.append(f"**Среда: {title}**\n\n{challenge}")
    if mode != "fix":
        parts += [f"**Вопрос первого просмотра**\n\n{question}", f"**Материал для проверки**\n\n{sample}"]
    for key in selected:
        item = ATOMS[key]
        parts.append(card(key) if full else f"- {item['title']} (`{key}`) — {item['check']}")
    return "\n\n".join(parts)


def front(name, description, body):
    # JSON strings are valid double-quoted YAML scalars.
    desc = json.dumps(description, ensure_ascii=False)
    return f"---\nname: {name}\ndescription: {desc}\n---\n\n{body.strip()}\n"


def skill_files():
    files = {}
    guide = [DATA["workflow"], "## Работа с правками", DATA["revision"], DATA["policy"], "## Мастера", ""]
    for group, (name, title, description, handoff) in GROUPS.items():
        guide.append(f"- [{title}](../{name}/SKILL.md) — {description}")
        members = [key for key, a in ATOMS.items() if a["group"] == group]
        body = [f"# {title}", description, "Сначала проверь задание, ближайшие проектные правила и утверждённые эталоны. Выбери только затронутые карточки. Для точечной правки сравни исходник и результат в одинаковом состоянии. Аудит ограничь наблюдениями, если исправления не запрошены."]
        for key in members:
            a = ATOMS[key]
            body.append(f"- [{a['title']}](references/{key}.md) — {a['when']}")
            files[atom_path(key)] = card(key)
            if key == "calibrate":
                files[atom_path(key)] += "\n[Открыть три обучающие пары](training.html). Это реконструкции прямых замечаний. Храни новые подтверждённые решения отдельно от неоценённых вариантов.\n"
            if key == "stress":
                files[atom_path(key)] += "\n[Выбрать испытания по типу содержимого](stress-cases.md).\n"
        body.extend([DATA["policy"], "При выборе внешнего источника открой [исследование и отбор](../desrid-design/references/sources.md)."])
        body.append(handoff)
        files[f"{name}/SKILL.md"] = front(name, description, "\n\n".join(body))
    guide += ["", "## Стартовые маршруты", ""]
    for profile, (name, question, sample, _) in PROFILES.items():
        links = ", ".join(f"[{ATOMS[key]['title']}](../{atom_path(key)})" for key in pick(profile, "new", []))
        guide.append(f"- **{name}**. {question} {sample} {links}.")
    guide += ["", "## Среды использования", ""]
    guide += [f"- **{title}**. {challenge}" for title, challenge in DATA["environments"].values()]
    guide += ["", "Для числовой приёмки используй [снимок координат](references/measure.js). Передай функции словарь имя → уникальный CSS-селектор через browser evaluate. Для слепого сравнения открой [протокол калибровки](../desrid-design-review/references/calibrate.md)."]
    guide += ["", "При подборе композиции, компонентов и цветов открой [исследование и отбор](references/sources.md). При запросе шрифта открой [Google Fonts](../desrid-foundations/references/google-fonts.md). Для живого экрана выполни [DOM-пробу](references/probe.js) до и после взаимодействия, а затем осмотри обнаруженные кандидаты.", ""]
    files[f"{ROOT_SKILL}/SKILL.md"] = front(ROOT_SKILL, "Маршрутизирует дизайн-задачи Desrid от локальной правки до нового продукта, редизайна или аудита. Выбирает профиль и предметные правила для веба, приложений, айдентики, презентаций и визуальных серий.", "\n".join(guide))
    files[f"{ROOT_SKILL}/references/sources.md"] = DATA["sources"]
    files[f"{ROOT_SKILL}/references/probe.js"] = PROBE
    files[f"{ROOT_SKILL}/references/measure.js"] = DATA["measure"]
    files["desrid-design-review/references/training.html"] = DATA["training"]
    files["desrid-design-review/references/stress-cases.md"] = stress_cases()
    return files


def compare_geometry(before, after, stable, gaps, axes, tolerance):
    if not math.isfinite(tolerance) or tolerance < 0:
        raise ValueError("Допуск должен быть конечным и неотрицательным.")
    if not stable and not gaps and not axes:
        raise ValueError("Задайте --stable, --gap-x или --align-y.")
    for field in ("viewport", "dpr"):
        if field not in before or before[field] != after.get(field):
            raise ValueError("Условия съёмки различаются или отсутствуют: " + field)

    def value(snap, anchor, prop):
        num = snap.get("boxes", {}).get(anchor, {}).get(prop)
        if type(num) not in (int, float) or not math.isfinite(num):
            raise ValueError(f"Нет координаты {anchor}.{prop}")
        return num

    differences = []
    for item in stable:
        anchor, prop = item.rsplit(".", 1)
        differences.append((item, value(after, anchor, prop) - value(before, anchor, prop), 0))
    for left, right, expected in gaps:
        expected = float(expected)
        if not math.isfinite(expected):
            raise ValueError("Зазор должен быть конечным.")
        differences.append((f"gap({left}, {right})", value(after, right, "left") - value(after, left, "right"), expected))
    for first, second in axes:
        differences.append((f"centerY({first}, {second})", value(after, first, "centerY") - value(after, second, "centerY"), 0))
    return [
        {
            "check": name,
            "actual": actual,
            "expected": expected,
            "tolerance": tolerance,
            "passed": abs(actual - expected) <= tolerance,
        }
        for name, actual, expected in differences
    ]


def paths_for(project, agent):
    kind = {"codex": [".agents"], "claude": [".claude"], "both": [".agents", ".claude"]}[agent]
    return [project / name / "skills" for name in kind]


def expected_tree(files):
    folders = {}
    for rel, content in files.items():
        name, sub = rel.split("/", 1)
        folders.setdefault(name, {})[sub] = (content.rstrip("\n") + "\n").encode("utf-8")
    return folders


def identical(path, wanted):
    if not path.is_dir() or path.is_symlink():
        return False
    entries = list(path.rglob("*"))
    if any(entry.is_symlink() for entry in entries):
        return False
    found = {entry.relative_to(path).as_posix() for entry in entries if entry.is_file()}
    return found == set(wanted) and all((path / rel).read_bytes() == data for rel, data in wanted.items())


def install(project, agent):
    project = project.resolve(strict=True)
    if not project.is_dir():
        raise ValueError("Нужна существующая папка проекта.")
    tree = expected_tree(skill_files())
    pending = []
    for base in paths_for(project, agent):
        if base.resolve() != base:
            raise ValueError(f"Каталог подключения переадресован: {base}")
        for name, wanted in tree.items():
            dest = base / name
            if dest.exists() or dest.is_symlink():
                if not identical(dest, wanted):
                    raise ValueError(f"Существующая папка отличается: {dest}. Сохраните локальные изменения и сравните версии.")
            else:
                pending.append((dest, wanted))
    if not pending:
        return "Текущая версия уже подключена."
    # Build each complete skill in the destination filesystem, then rename it.
    # An interrupted install is safely resumable: existing matching skills are skipped.
    for dest, wanted in pending:
        dest.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix=".desrid-build-", dir=dest.parent) as temp:
            stage = Path(temp) / dest.name
            for rel, data in wanted.items():
                target = stage / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
            if dest.exists() or dest.is_symlink():
                if identical(dest, wanted):
                    continue
                raise ValueError(f"Папка изменилась во время подключения: {dest}")
            try:
                stage.rename(dest)
            except OSError:
                if not identical(dest, wanted):
                    raise
    return f"Подключено папок навыков: {len(pending)}. Проект: {project}"


def main():
    parser = argparse.ArgumentParser(description="Desrid Design Harness · Python 3.8+ · работает без сети")
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("list", help="профили и карточки")
    sub.add_parser("sources", help="исследование сервисов и критерии выбора")
    font = sub.add_parser("font", help="получить HTML подключения Google Fonts CSS2")
    font.add_argument("family")
    font.add_argument("--weights", nargs="+", type=int, default=[400])
    sub.add_parser("probe", help="вывести JavaScript для диагностики открытого веб-экрана")
    sub.add_parser("measure", help="функция browser evaluate для снимка геометрии")
    scale = sub.add_parser("scale", help="целые чётные размеры по золотому сечению для макета")
    scale.add_argument("--base", type=int, default=16)
    stress = sub.add_parser("stress", help="показать входные данные и ожидаемое поведение")
    stress.add_argument("--kind", choices=DATA["stress_cases"], nargs="+", default=[])
    check = sub.add_parser("compare", help="сравнить два JSON-снимка measure")
    check.add_argument("before", type=Path)
    check.add_argument("after", type=Path)
    check.add_argument("--stable", action="append", default=[], metavar="NAME.PROPERTY")
    check.add_argument("--gap-x", nargs=3, action="append", default=[], metavar=("LEFT","RIGHT","PX"))
    check.add_argument("--align-y", nargs=2, action="append", default=[], metavar=("FIRST","SECOND"))
    check.add_argument("--tolerance", type=float, default=1)
    details = sub.add_parser("show", help="прочитать предметную карточку")
    details.add_argument("id", choices=ATOMS)
    route = sub.add_parser("plan", help="получить маршрут и критерии проверки")
    route.add_argument("profile", choices=PROFILES)
    route.add_argument("--mode", choices=MODES, default="new")
    route.add_argument("--focus", nargs="+", choices=ATOMS, default=[])
    route.add_argument("--full", action="store_true", help="включить полные инструкции карточек")
    route.add_argument("--env", nargs="+", choices=DATA["environments"], default=[])
    setup = sub.add_parser("install", help="подключить шесть навыков в конкретном проекте")
    setup.add_argument("project", type=Path)
    setup.add_argument("--agent", choices=["codex", "claude", "both"], default="codex")
    args = parser.parse_args()
    if args.action == "list":
        out = ["ПРОФИЛИ"] + [f"{k:12} {v[0]}" for k,v in PROFILES.items()]
        out += ["", "СРЕДЫ"] + [f"{k:12} {v[0]}" for k,v in DATA["environments"].items()]
        for group, (_, title, _, _) in GROUPS.items():
            out += ["", title.upper()] + [f"{k:12} {a['title']}" for k,a in ATOMS.items() if a["group"] == group]
        print("\n".join(out))
    elif args.action == "show":
        print(card(args.id) + "\n" + DATA["policy"])
    elif args.action == "font":
        print(font_embed(args.family, args.weights))
    elif args.action == "sources":
        print(DATA["sources"])
    elif args.action == "probe":
        print(PROBE)
    elif args.action == "measure":
        print(DATA["measure"])
    elif args.action == "scale":
        print(json.dumps(size_scale(args.base)))
    elif args.action == "stress":
        print(stress_cases(args.kind))
    elif args.action == "compare":
        snaps = [json.loads(p.read_text(encoding="utf-8-sig")) for p in (args.before,args.after)]
        results = compare_geometry(*snaps, args.stable, args.gap_x, args.align_y, args.tolerance)
        print(json.dumps(results, ensure_ascii=False, indent=2))
        if not all(row["passed"] for row in results):
            sys.exit(1)
    elif args.action == "plan":
        print(plan(args.profile, args.mode, args.focus, args.full, args.env))
    else:
        print(install(args.project, args.agent))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as err:
        sys.exit(f"Ошибка: {err}")
