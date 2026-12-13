#!/usr/bin/env python3
"""
Phase 1 Data Pipeline for ArchPlan Studio.
Converts the validated Markdown & HTML knowledge artifacts into structured JSON
files under src/data/ and runs integrity assertions.
"""
import json
import os
import re
import glob

ART_DIR = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/960c3293-fe85-437c-8d53-0411102304c6"
OUT_DIR = "/home/antigravity/archplan-studio/src/data"
os.makedirs(OUT_DIR, exist_ok=True)


def read_art(name: str) -> str:
    return open(os.path.join(ART_DIR, name), encoding="utf-8").read()


def parse_num(x: str):
    x = x.replace("*", "").replace(",", "").replace("(", "").replace(")", "").strip()
    try:
        return float(x)
    except ValueError:
        return None


def parse_md_table(text: str):
    rows = []
    headers = None
    for line in text.splitlines():
        s = line.strip()
        if not s.startswith("|"):
            continue
        if re.match(r"^\|[\s:\-\|]+\|$", s):
            continue
        cols = [c.strip() for c in s.strip("|").split("|")]
        if headers is None:
            headers = cols
        else:
            rows.append(cols)
    return headers or [], rows


def build_taxonomy():
    md = read_art("건축유형_분류표.md")
    sec2 = md.split("## 2. 대분류별 상세 분류표")[1].split("## 3.")[0]
    majors = []
    for block in re.split(r"\n### ", sec2)[1:]:
        title = block.splitlines()[0].strip()
        code, name = title.split(".", 1)
        code, name = code.strip(), name.strip()
        mids = []
        cur = None
        for line in block.splitlines():
            if not line.startswith("|") or line.startswith("|---") or "중분류 |" in line:
                continue
            cols = [c.strip() for c in line.strip().strip("|").split("|")]
            if len(cols) < 5:
                continue
            mid_raw, sub, law, core, pt = cols[:5]
            if mid_raw:
                mid_clean = mid_raw.replace("**", "").strip()
                mid_code = mid_clean.split()[0]
                mid_name = mid_clean[len(mid_code):].strip()
                cur = {"code": mid_code, "name": mid_name, "subs": []}
                mids.append(cur)
            if cur is not None:
                cur["subs"].append({
                    "name": sub,
                    "law": law,
                    "coreSpace": core,
                    "planningPoint": pt,
                })
        majors.append({"code": code, "name": name, "mids": mids})

    # Reverse map
    sec3 = md.split("## 3.")[1].split("## 4.")[0]
    _, rev_rows = parse_md_table(sec3)
    reverse_map = []
    cur_group = ""
    for r in rev_rows:
        if len(r) < 3:
            continue
        if r[0]:
            cur_group = r[0]
        reverse_map.append({"facilityGroup": cur_group, "legalUse": r[1], "typeCodes": r[2]})

    # Same type different law
    sec4 = md.split("## 4.")[1].split("## 5.")[0]
    _, same_rows = parse_md_table(sec4)
    same_type_diff_law = [
        {"buildingType": r[0], "criterion": r[1], "result": r[2]}
        for r in same_rows if len(r) >= 3
    ]

    # Area thresholds
    sec5 = md.split("## 5.")[1].split("## 6.")[0]
    _, thr_rows = parse_md_table(sec5)
    area_thresholds = []
    for r in thr_rows:
        if len(r) < 4:
            continue
        m = re.search(r"([\d,]+)\s*㎡", r[2])
        limit_sqm = int(m.group(1).replace(",", "")) if m else None
        area_thresholds.append({
            "buildingType": r[0],
            "neighborhoodUse": r[1],
            "criterion": r[2],
            "limitSqm": limit_sqm,
            "exceededUse": r[3],
        })

    # Concept links
    sec6 = md.split("## 6.")[1].split("## 참고")[0]
    _, cl_rows = parse_md_table(sec6)
    concept_links = [
        {"majorGroup": r[0], "recommendedConcepts": r[1]}
        for r in cl_rows if len(r) >= 2
    ]

    n_mids = sum(len(m["mids"]) for m in majors)
    n_subs = sum(len(mid["subs"]) for m in majors for mid in m["mids"])
    assert len(majors) == 13, f"Expected 13 majors, got {len(majors)}"
    assert n_mids == 51, f"Expected 51 mids, got {n_mids}"
    assert n_subs == 164, f"Expected 164 subs, got {n_subs}"

    out = {
        "counts": {"majors": len(majors), "mids": n_mids, "subs": n_subs},
        "majors": majors,
        "reverseMap": reverse_map,
        "sameTypeDiffLaw": same_type_diff_law,
        "areaThresholds": area_thresholds,
        "conceptLinks": concept_links,
    }
    json.dump(out, open(os.path.join(OUT_DIR, "taxonomy.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(f"taxonomy.json OK: {out['counts']}")
    return out


def build_programs():
    ov = read_art("스페이스프로그램_0_총괄.md")
    _, gross_rows = parse_md_table(ov.split("## 3. 유형별 그로싱 계수")[1].split("## 4.")[0])
    grossing_ranges = [
        {"major": r[0], "representative": r[1], "factorRange": r[2], "efficiency": r[3], "note": r[4] if len(r) > 4 else ""}
        for r in gross_rows if len(r) >= 4
    ]
    _, unit_rows = parse_md_table(ov.split("## 5. 자주 쓰는 원단위")[1].split("## 6.")[0])
    unit_standards = [
        {"category": r[0], "unit": r[1], "note": r[2] if len(r) > 2 else ""}
        for r in unit_rows if len(r) >= 2
    ]

    models = []
    files = sorted(glob.glob(os.path.join(ART_DIR, "스페이스프로그램_[1-5]_*.md")))
    assert len(files) == 5, f"Expected 5 program files, got {len(files)}"

    for fp in files:
        s = open(fp, encoding="utf-8").read()
        for part in re.split(r"\n## ", s)[1:]:
            hdr = part.splitlines()[0].strip()
            m = re.match(r"^([A-M][1-6])\s+(.+)$", hdr)
            if not m:
                continue
            code, title = m.group(1), m.group(2).strip()
            major_code = code[0]

            bm = re.search(r"\*\*기준 모델:\*\*\s*(.+)", part)
            asub = re.search(r"\*\*적용 소분류:\*\*\s*(.+)", part)
            base_model = bm.group(1).strip() if bm else ""
            applicable_subs = asub.group(1).strip() if asub else ""

            tbl_sec = part.split("### 스페이스 프로그램")[1].split("### 조닝")[0]
            rooms = []
            net_area = 0.0
            grossing_factor = 1.3
            grossing_area = 0.0
            gross_area = 0.0
            ext_note = ""
            ext_area = 0.0

            for line in tbl_sec.splitlines():
                if not line.startswith("|") or line.startswith("|---") or "실명" in line:
                    continue
                c = [x.strip() for x in line.strip().strip("|").split("|")]
                if len(c) < 5:
                    continue
                zone_col, name_col, qty_col, unit_col, sub_col = c[0], c[1], c[2], c[3], c[4]
                note_col = c[5] if len(c) > 5 else ""
                sub_val = parse_num(sub_col) or 0.0
                if "순면적" in zone_col:
                    net_area = sub_val
                    continue
                if "연면적" in zone_col and "외부" not in zone_col:
                    gross_area = sub_val
                    continue
                if "공용·코어" in zone_col or "그로싱" in name_col:
                    grossing_area = sub_val
                    fm = re.search(r"[×x]\s*([\d.]+)", name_col)
                    if fm:
                        grossing_factor = float(fm.group(1))
                    continue
                if "Z6" in zone_col or "외부" in zone_col:
                    ext_note = name_col + (f" ({note_col})" if note_col else "")
                    ext_area = sub_val
                    continue
                zm = re.match(r"^(Z[1-5])", zone_col)
                zcode = zm.group(1) if zm else "Z1"
                rooms.append({
                    "zone": zcode,
                    "zoneLabel": zone_col,
                    "name": name_col,
                    "qty": parse_num(qty_col) or 1,
                    "unitArea": parse_num(unit_col) or sub_val,
                    "subtotal": sub_val,
                    "note": note_col,
                })

            # Zoning section
            zon_sec = part.split("### 조닝")[1].split("### 소분류별 변형")[0]
            def extract_bullet(label):
                mm = re.search(rf"-\s*\*\*{label}:\*\*\s*(.+)", zon_sec)
                return mm.group(1).strip() if mm else ""

            mmd_m = re.search(r"```mermaid\n(.*?)```", zon_sec, re.S)
            mermaid_code = mmd_m.group(1).strip() if mmd_m else ""

            # Variants
            var_sec = part.split("### 소분류별 변형")[1]
            _, var_rows = parse_md_table(var_sec)
            variants = [
                {"sub": r[0], "programChange": r[1], "zoningChange": r[2]}
                for r in var_rows if len(r) >= 3
            ]

            models.append({
                "code": code,
                "majorCode": major_code,
                "title": title,
                "baseModel": base_model,
                "applicableSubs": applicable_subs,
                "rooms": rooms,
                "netArea": net_area,
                "grossingFactor": grossing_factor,
                "grossingArea": grossing_area,
                "grossArea": gross_area,
                "externalNote": ext_note,
                "externalArea": ext_area,
                "zoning": {
                    "horizontal": extract_bullet("수평 조닝"),
                    "vertical": extract_bullet("수직 조닝"),
                    "circulation": extract_bullet("동선 분리"),
                    "adjacency": extract_bullet("인접 관계"),
                    "mermaid": mermaid_code,
                },
                "variants": variants,
            })

    assert len(models) == 51, f"Expected 51 models, got {len(models)}"
    out = {
        "count": len(models),
        "grossingRanges": grossing_ranges,
        "unitStandards": unit_standards,
        "models": models,
    }
    json.dump(out, open(os.path.join(OUT_DIR, "programs.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(f"programs.json OK: {len(models)} models")
    return out


def build_process_and_mindmap(programs_data):
    # Extract DATA object directly from 건축계획_마인드맵.html via node so JS object literal parses 100% accurately
    html = read_art("건축계획_마인드맵.html")
    i = html.index("const DATA =")
    j = html.index("/* ============================ STATE")
    js_snippet = html[i:j] + "\nconsole.log(JSON.stringify(DATA));"
    import subprocess
    res = subprocess.run(["node", "-e", js_snippet], capture_output=True, text=True, check=True)
    mm_data = json.loads(res.stdout)

    # Add 10th branch: 스페이스 프로그램·조닝 (51 models grouped by majorCode)
    by_major = {}
    for m in programs_data["models"]:
        by_major.setdefault(m["majorCode"], []).append(m)

    prog_children = []
    for mc, mlist in by_major.items():
        prog_children.append({
            "t": f"{mc} 대분류 ({len(mlist)}종)",
            "d": [f"중분류 {len(mlist)}개 기준 모델 + 조닝"],
            "c": [
                {
                    "t": f"{m['code']} {m['title']}",
                    "d": [
                        f"기준: {m['baseModel']}",
                        f"순면적 {int(m['netArea']):,}㎡ / 연면적 {int(m['grossArea']):,}㎡ (×{m['grossingFactor']})",
                        f"수직: {m['zoning']['vertical']}",
                    ],
                }
                for m in mlist
            ],
        })

    mm_data["c"].append({
        "t": "⑩ 스페이스 프로그램·조닝",
        "d": ["51개 중분류 기준 모델의 6존 면적표 + 수평·수직·동선·인접 조닝"],
        "c": prog_children,
    })

    json.dump(mm_data, open(os.path.join(OUT_DIR, "mindmap.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(f"mindmap.json OK: {len(mm_data['c'])} top branches")

    # Build structured process.json from the mindmap branches + markdown docs
    # Branches: 0=기초조사, 1=통합 프로세스 30단계, 2=컨셉 정의, 3=컨셉 도출 7단계, 4=컨셉 유형 6종, 5=개념 위계 7종, 6=디자인 요소 도출 6단계
    process_out = {
        "research": mm_data["c"][0],
        "master30": mm_data["c"][1],
        "conceptDef": mm_data["c"][2],
        "concept7": mm_data["c"][3],
        "conceptTypes6": mm_data["c"][4],
        "hierarchy7": mm_data["c"][5],
        "designDerivation6": mm_data["c"][6],
    }
    json.dump(process_out, open(os.path.join(OUT_DIR, "process.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print("process.json OK")


if __name__ == "__main__":
    build_taxonomy()
    prog = build_programs()
    build_process_and_mindmap(prog)
    print("ALL DATA PIPELINE BUILDS SUCCEEDED")
