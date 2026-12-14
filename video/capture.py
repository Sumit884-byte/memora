"""Capture real screenshots of the running app for the demo video.
Run with the app served at http://localhost:5173 (npm start):  python video/capture.py"""
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:5173/'
OUT = Path(__file__).resolve().parent / 'shots'
OUT.mkdir(exist_ok=True)


def shot(pg, name, sel=None):
    pg.wait_for_timeout(500)
    if sel:
        pg.locator(sel).first.scroll_into_view_if_needed()
        pg.evaluate("scrollBy(0,-90)")
        pg.wait_for_timeout(250)
    pg.screenshot(path=str(OUT / f'{name}.png'))
    print('saved', name)


def answer(pg, conf='medium', pick=0):
    if pg.locator('#answer-text').count():
        pg.fill('#answer-text', 'zzz')
    else:
        radios = pg.locator('[role=radio][id^=choice-]')
        radios.nth(min(pick, radios.count() - 1)).click()
    pg.click(f'#conf-{conf}')
    pg.locator('button[form=answer-form]').click()
    pg.wait_for_selector('#feedback-heading')


def next_q(pg):
    pg.click('button:has-text("Next question")')
    pg.wait_for_selector('#q-heading, #done-h')
    return pg.locator('#q-heading').count() > 0


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1600, 'height': 1000}, device_scale_factor=1.2)
    pg = ctx.new_page()
    pg.goto(BASE); pg.wait_for_selector('#goal-text')
    shot(pg, '01-today-empty')
    if __import__('sys').argv[1:] == ['offline']:
        pg.goto(BASE); pg.wait_for_function('navigator.serviceWorker.controller !== null', timeout=15000)
        ctx.set_offline(True); pg.reload(); pg.wait_for_selector('#goal-text')
        pg.goto(BASE + '#learn'); pg.wait_for_selector('#q-heading'); pg.wait_for_timeout(800); shot(pg, '22-offline-learn')
        m = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2).new_page()
        m.goto(BASE + '#learn'); m.wait_for_selector('#q-heading'); m.wait_for_timeout(500)
        m.screenshot(path=str(OUT / '23-mobile.png')); print('saved mobile'); raise SystemExit

    # Fractions pack
    pg.goto(BASE + '#learn'); pg.wait_for_selector('#q-heading')
    pg.click('#pack-select'); pg.locator('[role=option]:has-text("fraction")').first.click()
    pg.wait_for_selector('#q-heading'); pg.wait_for_timeout(300)
    if pg.locator('#answer-text').count():
        pg.fill('#answer-text', '8')
    else:
        pg.locator('[role=radio][id^=choice-]').first.click()
    pg.click('#conf-high')
    shot(pg, '02-learn-question')
    pg.locator('button[form=answer-form]').click(); pg.wait_for_selector('#feedback-heading')
    tries = 0
    while pg.locator('#activity-h').count() == 0 and tries < 12:
        next_q(pg); answer(pg, 'high', pick=tries % 3); tries += 1
    shot(pg, '03-learn-misconception', '#feedback-heading')
    shot(pg, '03b-learn-activity', '#activity-h')
    # Why this question
    next_q(pg)
    why = pg.locator('button:has-text("Why this question")')
    if why.count():
        why.first.click()
    shot(pg, '04-learn-why')
    # Build some history
    for i in range(14):
        answer(pg, ['high', 'medium', 'low'][i % 3], pick=(i * 2) % 4)
        if not next_q(pg):
            break

    pg.goto(BASE + '#today'); pg.wait_for_selector('#goal-text'); shot(pg, '05-today')
    pg.evaluate("scrollTo(0, 650)"); shot(pg, '06-today-trend')

    pg.goto(BASE + '#practice'); pg.wait_for_selector('.set-grid'); shot(pg, '07-practice')
    pg.evaluate("scrollTo(0, 560)"); shot(pg, '08-practice-sets')
    pg.click('button:has-text("Revision notes")'); pg.wait_for_selector('.notes'); shot(pg, '09-notes')
    pg.evaluate("scrollTo(0, 520)"); shot(pg, '10-notes-mistakes')

    pg.goto(BASE + '#tests'); pg.wait_for_selector('#test-form'); shot(pg, '11-tests')
    pg.click('#test-form button[type=submit]'); pg.wait_for_selector('#tq-heading')
    n = pg.locator('.pal').count()
    for i in range(n):
        if pg.locator('#tanswer-text').count():
            pg.fill('#tanswer-text', '1')
        else:
            pg.locator('[role=radio][id^=tc-]').nth(i % 2).click()
        pg.click('#tconf-medium')
        if i == 3:
            shot(pg, '12-test-running')
        if i < n - 1:
            pg.click('button:has-text("Next")'); pg.wait_for_timeout(50)
    pg.click('button:has-text("Finish test")'); pg.wait_for_selector('#result-h'); pg.evaluate("scrollTo(0,0)")
    shot(pg, '13-test-result')
    pg.evaluate("scrollTo(0, 700)"); shot(pg, '14-test-analysis')

    pg.goto(BASE + '#progress'); pg.wait_for_selector('.skill-card'); shot(pg, '15-progress')
    pg.goto(BASE + '#teacher'); pg.wait_for_selector('.skills-table'); shot(pg, '16-teacher')
    pg.evaluate("scrollTo(0, 760)"); shot(pg, '17-teacher-insight')
    pg.click('#src-imported'); pg.wait_for_selector('.msg'); pg.evaluate("scrollTo(0,0)"); shot(pg, '18-teacher-kanon')
    pg.click('#src-synthetic')

    pg.goto(BASE + '#settings'); pg.wait_for_selector('#highContrast'); shot(pg, '19-settings')
    pg.click('#locale'); pg.click('[role=option]:has-text("Español")'); pg.wait_for_timeout(300)
    pg.goto(BASE + '#today'); pg.wait_for_selector('#goal-text'); shot(pg, '20-today-es')
    pg.goto(BASE + '#settings'); pg.wait_for_selector('#locale')
    pg.click('#locale'); pg.click('[role=option]:has-text("English")')
    pg.click('#theme'); pg.click('[role=option]:has-text("Light")'); pg.wait_for_timeout(300)
    pg.goto(BASE + '#today'); pg.wait_for_selector('#goal-text'); shot(pg, '21-today-light')
    pg.goto(BASE + '#settings'); pg.wait_for_selector('#theme')
    pg.click('#theme'); pg.click('[role=option]:has-text("Dark")')

    # Offline
    pg.goto(BASE); pg.wait_for_function('navigator.serviceWorker.controller !== null', timeout=15000)
    ctx.set_offline(True)
    pg.reload(); pg.wait_for_selector('#goal-text')
    pg.click('#pack-select'); pg.locator('[role=option]:has-text("Spanish"), [role=option]:has-text("articles")').first.click()
    pg.goto(BASE + '#learn'); pg.wait_for_selector('#q-heading'); shot(pg, '22-offline-learn')
    ctx.set_offline(False)

    m = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2).new_page()
    m.goto(BASE + '#learn'); m.wait_for_selector('#q-heading'); m.wait_for_timeout(500)
    m.screenshot(path=str(OUT / '23-mobile.png')); print('saved mobile')
    b.close()
