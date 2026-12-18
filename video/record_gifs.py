"""Short screen recordings of Memora, turned into GIFs for the project page.

Serve the app at http://localhost:5173 (npm start), then:
    python video/record_gifs.py [demo-states.json]
Writes docs/media/*.gif (needs ffmpeg).
"""
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:5173/'
OUT = Path(__file__).resolve().parent.parent / 'docs' / 'media'
OUT.mkdir(parents=True, exist_ok=True)
STATES = json.loads(Path(sys.argv[1]).read_text()) if len(sys.argv) > 1 else {}
VIEW = {'width': 1280, 'height': 800}


def to_gif(webm, name, start=0.0, width=880, fps=12):
    pal = f'fps={fps},scale={width}:-1:flags=lanczos'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{start:.2f}', '-i', str(webm), '-vf',
                    f'{pal},split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];'
                    '[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
                    str(OUT / f'{name}.gif')], check=True)
    print('saved', name, round((OUT / f'{name}.gif').stat().st_size / 1e6, 2), 'MB')


def pick_pack(pg, text):
    pg.click('#pack-select')
    pg.locator(f'[role=option]:has-text("{text}")').first.click()
    pg.wait_for_timeout(400)


def load_states(pg):
    pg.evaluate("""async (states) => {
      const db = await new Promise((res) => { const r = indexedDB.open('memora'); r.onsuccess = () => res(r.result); });
      const tx = db.transaction(['progress', 'settings'], 'readwrite');
      for (const [id, st] of Object.entries(states)) tx.objectStore('progress').put(st, id);
      tx.objectStore('settings').put('math-fractions', 'lastPack');
      await new Promise((res) => { tx.oncomplete = res; });
    }""", STATES)


def scroll_to(pg, sel, up=40):
    pg.locator(sel).first.evaluate("el => el.scrollIntoView({block: 'start'})")
    pg.evaluate(f"scrollBy(0,-{up})")


def clip(browser, name, action, **gif):
    tmp = Path(tempfile.mkdtemp())
    ctx = browser.new_context(viewport=VIEW, record_video_dir=str(tmp), record_video_size=VIEW)
    pg = ctx.new_page()
    t0 = time.monotonic()
    start = action(pg, lambda: time.monotonic() - t0) or 0.0
    pg.wait_for_timeout(1200)
    ctx.close()
    to_gif(next(tmp.glob('*.webm')), name, start=start, **gif)
    shutil.rmtree(tmp)


def slide(pg, rng, values, pause=260):
    for v in values:
        rng.fill(str(v)); pg.wait_for_timeout(pause)


def explain(pg, now):
    pg.goto(BASE + '#learn'); pg.wait_for_selector('#q-heading')
    pick_pack(pg, 'fraction'); pg.wait_for_selector('#q-heading')
    for i in range(20):
        start = now()
        pg.wait_for_timeout(900)
        if pg.locator('#answer-text').count():
            pg.locator('#answer-text').press_sequentially('2/5', delay=120)
        else:
            radios = pg.locator('[role=radio][id^=choice-]')
            radios.nth(min(1 + i % 2, radios.count() - 1)).click()
        pg.wait_for_timeout(500)
        pg.click('#conf-high'); pg.wait_for_timeout(400)
        pg.locator('button[form=answer-form]').click()
        pg.wait_for_selector('#feedback-heading')
        if pg.locator('.explain').count() and 'Likely cause' in pg.locator('.explain').inner_text():
            break
        pg.click('button:has-text("Next question")'); pg.wait_for_selector('#q-heading')
    pg.wait_for_timeout(1200)
    scroll_to(pg, '#explain-h', up=120); pg.wait_for_timeout(1800)
    pg.locator('button:has-text("Explain it more simply")').click()
    pg.wait_for_timeout(2500)
    return start


def explore(pg, now):
    pg.goto(BASE + '#explore'); pg.wait_for_selector('#pack-select')
    pick_pack(pg, 'fraction'); pg.wait_for_selector('#fraction-strips-h')
    scroll_to(pg, '#fraction-strips-h')
    start = now()
    pg.wait_for_timeout(700)
    r = pg.locator('[aria-labelledby="fraction-strips-h"] input[type=range]')
    slide(pg, r.nth(0), [3, 4, 5, 6, 8])
    slide(pg, r.nth(2), [2, 3, 4, 5, 6])
    slide(pg, r.nth(3), [2, 3, 4, 5, 6])
    pg.wait_for_timeout(1200)
    return start


def ecosystem(pg, now):
    pg.goto(BASE + '#explore'); pg.wait_for_selector('#pack-select')
    pick_pack(pg, 'Ecosystem'); pg.wait_for_selector('#population-h')
    scroll_to(pg, '#population-h')
    start = now()
    pg.wait_for_timeout(900)
    rng = pg.locator('[aria-labelledby="population-h"] input[type=range]').first
    cur = int(rng.input_value())
    slide(pg, rng, list(range(cur, -1, -max(1, cur // 6))) + [0], pause=420)
    pg.wait_for_timeout(1800)
    return start


def jump(pg, now):
    pg.goto(BASE + '#today'); pg.wait_for_selector('#plan-h, main h1')
    load_states(pg); pg.reload(); pg.wait_for_selector('#plan-h')
    start = now()
    pg.wait_for_timeout(900)
    pg.keyboard.press('Control+k'); pg.wait_for_selector('#jump-input')
    pg.wait_for_timeout(500)
    pg.keyboard.type('eco', delay=220); pg.wait_for_timeout(900)
    pg.keyboard.press('Enter'); pg.wait_for_timeout(1500)
    pg.keyboard.press('Control+k'); pg.wait_for_selector('#jump-input')
    pg.keyboard.type('prog', delay=220); pg.wait_for_timeout(700)
    pg.keyboard.press('Enter'); pg.wait_for_timeout(1800)
    return start


def plan(pg, now):
    pg.goto(BASE + '#today'); pg.wait_for_selector('main h2, main h1, #plan-h')
    load_states(pg); pg.reload(); pg.wait_for_selector('#plan-h')
    scroll_to(pg, '#plan-h', up=100)
    start = now()
    pg.wait_for_timeout(1000)
    for m in ['10', '30', '60', '20']:
        pg.locator('section[aria-labelledby="plan-h"] [role=radio]').filter(has_text=m).first.click()
        pg.wait_for_timeout(1300)
    return start


with sync_playwright() as p:
    b = p.chromium.launch()
    only = sys.argv[2:]
    for n, f in [('explain-mistake', explain), ('fraction-strips', explore), ('food-chain', ecosystem), ('quick-jump', jump)]:
        if not only or n in only:
            clip(b, n, f)
    if STATES and (not only or 'study-plan' in only):
        clip(b, 'study-plan', plan)
    b.close()
