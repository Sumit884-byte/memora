"""Screenshots of the Memora V2 features for the demo video.

Serve the app at http://localhost:5173 (npm start; .env.local with a Fireworks key
enables the AI step), then:
    python video/capture_v2.py [demo-states.json]

The optional JSON maps pack id -> saved engine state (simulated practice history)
so the dashboard and planner have something to show.
"""
import json
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:5173/'
OUT = Path(__file__).resolve().parent / 'shots'
OUT.mkdir(exist_ok=True)
STATES = json.loads(Path(sys.argv[1]).read_text()) if len(sys.argv) > 1 else {}


def shot(pg, name, sel=None, up=90):
    pg.wait_for_timeout(500)
    if sel:
        pg.locator(sel).first.evaluate("el => el.scrollIntoView({block: 'start'})")
        pg.evaluate(f"scrollBy(0,-{up})")
        pg.wait_for_timeout(400)
    pg.screenshot(path=str(OUT / f'{name}.png'))
    print('saved', name)


def pick_pack(pg, text):
    pg.click('#pack-select')
    pg.locator(f'[role=option]:has-text("{text}")').first.click()
    pg.wait_for_timeout(400)


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1600, 'height': 1000}, device_scale_factor=1.2)
    pg = ctx.new_page()

    # 1. Explain my mistake, on a fresh learner.
    pg.goto(BASE + '#learn'); pg.wait_for_selector('#q-heading')
    pick_pack(pg, 'fraction'); pg.wait_for_selector('#q-heading')
    for i in range(16):
        if pg.locator('#answer-text').count():
            pg.fill('#answer-text', '2/5')
        else:
            radios = pg.locator('[role=radio][id^=choice-]')
            radios.nth(min(1 + i % 2, radios.count() - 1)).click()
        pg.click('#conf-high')
        pg.locator('button[form=answer-form]').click()
        pg.wait_for_selector('#feedback-heading')
        if pg.locator('.explain').count() and 'Likely cause' in pg.locator('.explain').inner_text():
            break
        pg.click('button:has-text("Next question")'); pg.wait_for_selector('#q-heading')
    pg.locator('button:has-text("Explain it more simply")').click()
    shot(pg, 'v2-explain', '#explain-h', up=140)

    # 2. Load the simulated history.
    pg.evaluate("""async (states) => {
      const db = await new Promise((res) => { const r = indexedDB.open('memora'); r.onsuccess = () => res(r.result); });
      const tx = db.transaction(['progress', 'settings'], 'readwrite');
      for (const [id, st] of Object.entries(states)) tx.objectStore('progress').put(st, id);
      tx.objectStore('settings').put('math-fractions', 'lastPack');
      await new Promise((res) => { tx.oncomplete = res; });
    }""", STATES)
    pg.goto(BASE + '#today'); pg.reload(); pg.wait_for_selector('#plan-h')
    shot(pg, 'v2-today-plan', '#plan-h', up=120)

    pg.keyboard.press('Control+k'); pg.wait_for_selector('#jump-input')
    pg.keyboard.type('eco')
    shot(pg, 'v2-jump')
    pg.keyboard.press('Escape')

    # 3. Explore.
    pg.goto(BASE + '#explore'); pg.wait_for_selector('#fraction-strips-h')
    pick_pack(pg, 'fraction'); pg.wait_for_selector('#fraction-strips-h')
    shot(pg, 'v2-explore-strips', '#fraction-strips-h', up=40)
    adder = pg.locator('[aria-labelledby="fraction-adder-h"]')
    adder.locator('input[type=range]').nth(2).fill('6')
    form = pg.locator('form[aria-labelledby="fraction-adder-ch-h"]')
    form.locator('input').first.fill('5/6')
    form.locator('#fraction-adder-ch-conf-medium').click()
    form.locator('button[type=submit]').click(); pg.wait_for_selector('#fraction-adder-ch-result')
    shot(pg, 'v2-explore-adder', '#fraction-adder-h', up=40)
    pick_pack(pg, 'Ecosystem'); pg.wait_for_selector('#population-h')
    pop = pg.locator('[aria-labelledby="population-h"]')
    pop.locator('input[type=range]').first.fill('0')
    shot(pg, 'v2-explore-pop', '#population-h', up=40)

    # 4. Dashboard.
    pg.goto(BASE + '#progress'); pick_pack(pg, 'fraction'); pg.wait_for_selector('#dna-h')
    shot(pg, 'v2-progress')
    shot(pg, 'v2-upcoming', '#up-h', up=150)
    shot(pg, 'v2-dna', '#dna-h', up=150)
    shot(pg, 'v2-map', '#map-h', up=150)
    pg.goto(BASE + '#notes'); pg.wait_for_selector('#order-l')
    shot(pg, 'v2-notes')

    # 5. Teacher Insights 2.0.
    pg.goto(BASE + '#teacher'); pg.wait_for_selector('#trend-h')
    shot(pg, 'v2-teacher-attention', '#att-h', up=150)
    shot(pg, 'v2-teacher-trend', '#trend-h', up=150)

    # 6. AI pack draft (needs the server's key and a connection).
    pg.goto(BASE + '#teacher'); pg.wait_for_selector('#ai-h')
    if pg.locator('#ai-create:not([disabled])').count():
        pg.fill('#ai-subject', 'Physics'); pg.fill('#ai-topic', "Newton's laws of motion")
        pg.fill('#ai-level', 'Grades 8-9'); pg.fill('#ai-notes', 'Everyday examples: bikes, carts, rockets.')
        shot(pg, 'v2-ai-form', '#ai-h', up=200)
        pg.click('#ai-create')
        pg.wait_for_timeout(15000)
        shot(pg, 'v2-ai-working', '#ai-h', up=200)
        pg.wait_for_selector('#teacher-msg', timeout=300000)
        shot(pg, 'v2-ai-done', '#teacher-msg', up=120)
        pg.goto(BASE + '#learn'); pick_pack(pg, 'Newton'); pg.wait_for_selector('#q-heading')
        shot(pg, 'v2-ai-learn')
    else:
        print('AI builder unavailable: skipped')
    b.close()
