"""FitLife end-to-end browser test (desktop 1906x790 and phone 390x844).

Start the dev server first:  npm run dev:fitlife   (port 5173; or set FITLIFE_URL)
Then:                         python e2e/fitlife_e2e.py
Screenshots go to e2e/fitlife_shots/ (ignored by git). Exit code 1 if any step fails.

The browser clock is set to 6:40 pm Colombo today, so the gym is open, busy and
outside ladies-only hours whatever time the test is run.
"""
import os, re, sys
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright

BASE = os.environ.get('FITLIFE_URL', 'http://localhost:5173').rstrip('/')
OUT = os.path.join(os.path.dirname(__file__), 'fitlife_shots')
os.makedirs(OUT, exist_ok=True)
CLOCK = datetime.now(timezone.utc).strftime('%Y-%m-%dT13:10:00Z')  # 18:40 in Colombo
errors, steps = [], []
# pages that must fit the owner's 1906x790 screen without scrolling
FIT = ['dashboard', 'members', 'payments', 'attendance', 'reminders', 'reports', 'classes', 'training', 'settings']


def shot(page, name, full=False):
    page.screenshot(path=os.path.join(OUT, f'{name}.png'), full_page=full)


def step(name, ok=True, note=''):
    steps.append((name, bool(ok), note))
    print(('OK  ' if ok else 'FAIL') + f' {name} {note}', flush=True)


def watch(page, tag):
    page.on('pageerror', lambda e: errors.append(f'{tag} pageerror: {e}'))
    page.on('console', lambda m: m.type == 'error' and errors.append(f'{tag} console: {m.text}'))


def toast(page, timeout=6000):
    page.wait_for_selector('.toast', timeout=timeout)
    return page.locator('.toast').last.inner_text()


def no_side_scroll(page):
    return page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1')


with sync_playwright() as p:
    b = p.chromium.launch()

    # ================================================================ desktop
    ctx = b.new_context(viewport={'width': 1906, 'height': 790})
    page = ctx.new_page(); watch(page, 'desktop')
    page.clock.install(time=CLOCK)

    # --- public website
    page.goto(BASE + '/')
    page.wait_for_selector('#plan-grid .plan')
    step('home: 5 plans', page.locator('#plan-grid .plan').count() == 5)
    step('home: class timetable', page.locator('#tt .cls').count() >= 10, f"{page.locator('#tt .cls').count()} classes")
    step('home: open-now strip', 'Open now' in page.inner_text('#open-now'))
    step('home: busy chart from check-ins', page.locator('#busy-chart span').count() == 17)
    step('home: gym system button in the footer', page.locator('.foot .btn.sys').is_visible())
    shot(page, '01-home')
    for sec in ['plans', 'hours', 'classes', 'training', 'contact']:
        page.locator(f'#{sec}').scroll_into_view_if_needed(); page.wait_for_timeout(700)
        shot(page, f'02-home-{sec}')
    page.click('#plan-grid .plan:nth-child(2) .btn')
    page.wait_for_url(re.compile(r'join\.html\?plan='))
    step('plan card opens join form with that plan', page.locator('input[name=plan][value=quarter]').is_checked())

    # --- join online
    page.click('button[type=submit]')
    step('join: empty form shows what is missing', 'full name' in page.inner_text('#err'))
    page.fill('input[name=name]', 'Kavindi Perera')
    page.click('label:has(input[name=gender][value=f])')
    for n, v in [('dd', '4'), ('mm', '7'), ('yyyy', '1998')]:
        page.fill(f'input[name={n}]', v)
    page.fill('input[name=phone]', '077 123 4567')
    page.fill('input[name=ename]', 'Nimal Perera (father)')
    page.fill('input[name=ephone]', '071 987 6543')
    page.click('label:has(input[value="Back or knee pain"])')
    page.click('label.consent')
    total = page.inner_text('#sum .tot b')
    shot(page, '03-join-filled')
    page.click('button[type=submit]')
    page.wait_for_selector('#done:not([hidden])')
    step('join: sent, WhatsApp preview shown', 'Kavindi' in page.inner_text('#wa-body'), f'first payment {total}')
    step('join: form hidden after sending', page.locator('#form').is_hidden())
    shot(page, '04-join-done')

    # --- front desk approves the sign-up
    page.goto(BASE + '/app/#/members/joins')
    page.wait_for_selector('.modal')
    row = page.locator('.modal .plist > div', has_text='Kavindi Perera')
    step('dashboard: sign-up waiting', row.count() == 1)
    shot(page, '05-signups')
    row.get_by_role('button', name='Approve + receipt').click()
    msg = toast(page)
    m = re.search(r'FL-\d{4}', msg)
    new_no = m.group(0) if m else ''
    step('dashboard: approved with a member number', bool(new_no), new_no)
    page.keyboard.press('Escape')

    # --- roles: the front desk has no reports or settings; sign out, then sign in as the owner
    step('front desk: no reports or settings in the menu', page.locator('.sh-link', has_text='Settings').count() == 0)
    page.goto(BASE + '/app/#/settings'); page.wait_for_selector('.pg')
    step('front desk: settings say owner only', 'Only the owner' in page.inner_text('.pg'))
    page.click('.sh-out')
    page.wait_for_selector('.login .roles')
    step('sign out shows the sign-in screen'); shot(page, '06-sign-in')
    page.reload(); page.wait_for_selector('.login .roles')
    step('still signed out after reload')
    page.locator('.roles button', has_text='Owner').first.click()
    page.wait_for_selector('.sh-link >> text=Settings')
    step('signed in as owner')

    # --- every owner page renders and fits the screen
    for name in FIT:
        page.goto(BASE + f'/app/#/{name}')
        page.wait_for_selector('.pg'); page.wait_for_timeout(400)
        placeholder = page.locator('text=next step').count() > 0
        fits = page.evaluate("(() => { const p = document.querySelector('.pg'); return p.scrollHeight <= p.clientHeight + 2 })()")
        step(f'page {name}', not placeholder and fits, '' if fits else 'scrolls at 1906x790')
        shot(page, f'10-{name}')

    # --- members: drawer, renew + receipt
    page.goto(BASE + '/app/#/members')
    page.locator('.tr.click.mem-row').first.click()
    page.wait_for_selector('.drawer')
    step('member drawer opens'); shot(page, '11-member-drawer')
    page.keyboard.press('Escape')
    page.goto(BASE + '/app/#/dashboard'); page.wait_for_selector('.kpis')
    page.get_by_role('button', name='Renew + receipt').first.click()
    page.wait_for_selector('.modal input')
    page.fill('.modal input', new_no or 'FL-0001')
    page.locator('.modal .picker button').first.click()
    page.wait_for_selector('.modal footer')
    shot(page, '12-renew')
    page.locator('.modal footer .btn.fill').click()
    note = toast(page)
    step('renew + receipt', 'eceipt' in note or 'enewed' in note, note[:80].replace('\n', ' '))

    # --- door kiosk
    page.goto(BASE + '/app/#/door')
    page.wait_for_selector('.door-card')
    page.fill('.door-type input', new_no)
    page.press('.door-type input', 'Enter')
    page.wait_for_selector('.door-card.allowed, .door-card.grace, .door-card.denied')
    step('door: new member allowed in', page.locator('.door-card.allowed').count() == 1, page.inner_text('.door-reason'))
    shot(page, '13-door-allowed')
    page.fill('.door-type input', 'FL-9999'); page.press('.door-type input', 'Enter'); page.wait_for_timeout(300)
    step('door: unknown card stopped', page.locator('.door-card.denied').count() == 1)
    results = set()
    for i in range(page.locator('.door-demo button').count()):
        page.locator('.door-demo button').nth(i).click(); page.wait_for_timeout(250)
        results.add(page.get_attribute('.door-card', 'class').split()[-1])
    step('door: sample cards give green, amber and red', {'allowed', 'grace', 'denied'} <= results, ', '.join(sorted(results)))
    shot(page, '14-door-sample')

    # --- classes: open a class and its roster
    page.goto(BASE + '/app/#/classes')
    page.locator('.cls-card:not(.ended)').first.click()
    page.wait_for_selector('.modal')
    step('class roster opens'); shot(page, '15-class')
    page.keyboard.press('Escape')

    # --- reports month switch
    page.goto(BASE + '/app/#/reports'); page.wait_for_selector('.rep-grid')
    page.locator('.seg button').first.click(); page.wait_for_timeout(300)
    step('reports: earlier month', 'Income in' in page.inner_text('.pay-kpis'))
    shot(page, '16-reports-earlier')

    # --- settings change shows on the website, then put it back
    page.goto(BASE + '/app/#/settings'); page.wait_for_selector('.plan-tbl')
    page.fill('input[aria-label="Monthly price"]', '4800')
    page.get_by_role('button', name='Save plans').click(); toast(page)
    site = ctx.new_page(); watch(site, 'site'); site.clock.install(time=CLOCK)
    site.goto(BASE + '/'); site.wait_for_selector('#hero-plans a')
    step('settings: new price on the website', '4,800' in site.inner_text('#hero-plans a >> nth=0'))
    page.fill('input[aria-label="Ladies-only hours from"] >> nth=0', '21:00')
    page.fill('input[aria-label="Ladies-only hours until"] >> nth=0', '23:00')
    page.get_by_role('button', name='Save hours').click()
    step('settings: hours outside opening refused', 'outside opening hours' in toast(page))
    page.get_by_role('button', name='Undo').click()
    page.fill('input[aria-label="Monthly price"]', '4500')
    page.get_by_role('button', name='Save plans').click(); toast(page)
    step('settings: activity log records changes', 'plan saved' in page.inner_text('.plist.log'))
    site.close()

    # --- trainer view and pay-by-link page on the desktop
    page.goto(BASE + '/app/#/trainer/tr-ishara'); page.wait_for_selector('.tv-top')
    step('trainer view'); shot(page, '17-trainer')
    page.goto(BASE + '/app/#/pay/FL-0001'); page.wait_for_selector('.pp-card')
    step('pay-by-link page'); shot(page, '18-paypage')

    # ================================================================ phone
    mc = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    mp = mc.new_page(); watch(mp, 'phone')
    mp.clock.install(time=CLOCK)

    for path, sel, name in [('/', '#plan-grid .plan', 'home'), ('/join.html', '.pc', 'join')]:
        mp.goto(BASE + path); mp.wait_for_selector(sel)
        step(f'phone {name}: no sideways scroll', no_side_scroll(mp))
        shot(mp, f'20-phone-{name}')
    mp.goto(BASE + '/')
    mp.locator('#classes').scroll_into_view_if_needed(); mp.wait_for_timeout(700)
    mp.locator('.ttm-days button').nth(3).click(); mp.wait_for_timeout(200)
    step('phone home: one-day class list', mp.locator('#ttm .cls, #ttm .none').count() >= 1)
    shot(mp, '21-phone-classes')

    # member app: sample member with a trainer
    mp.goto(BASE + '/app/#/me'); mp.wait_for_selector('.ma-demos button')
    shot(mp, '22-ma-signin')
    mp.locator('.ma-demos button').first.click()
    mp.wait_for_selector('.ma-qr')
    step('member app: card with QR'); shot(mp, '23-ma-home')
    mp.goto(BASE + '/app/#/me/classes'); mp.wait_for_selector('.ma-days')
    booked = False
    for i in range(7):
        mp.locator('.ma-days button').nth(i).click(); mp.wait_for_timeout(150)
        btn = mp.locator('.ma-class button.fill:not([disabled])')
        if btn.count():
            btn.first.click(); booked = 'Booked' in toast(mp); break
    step('member app: book a class', booked)
    shot(mp, '24-ma-classes')
    for tab in ['training', 'progress', 'account']:
        mp.goto(BASE + f'/app/#/me/{tab}'); mp.wait_for_selector('.ma-body'); mp.wait_for_timeout(200)
        step(f'member app {tab}', no_side_scroll(mp)); shot(mp, f'25-ma-{tab}')

    # member app: expired member renews online
    mp.evaluate("localStorage.removeItem('fitlife.member')")
    mp.goto(BASE + '/app/#/me'); mp.reload(); mp.wait_for_selector('.ma-demos button')
    mp.locator('.ma-demos button', has_text='Expired').click()
    mp.wait_for_selector('.ma-alert')
    mp.click('.ma-alert'); mp.wait_for_selector('.co-pay')
    shot(mp, '26-ma-renew')
    mp.click('.co-pay')                       # Continue to pay
    mp.wait_for_selector('.co-methods'); mp.click('.co:has(.co-methods) .co-pay')  # PayHere: Pay
    step('member app: renewed and paid online', 'Renewed' in toast(mp, 10000))
    shot(mp, '27-ma-renewed')

    # pay-by-link from a WhatsApp reminder
    mp.goto(BASE + '/app/#/pay/FL-0002'); mp.wait_for_selector('.pp-card')
    if mp.locator('.pp-pay').count():
        mp.click('.pp-pay'); mp.wait_for_selector('.co-methods'); mp.click('.co:has(.co-methods) .co-pay')
        mp.wait_for_selector('.pp-done', timeout=10000)
        step('pay page: paid online')
    else:
        step('pay page: nothing owed', True)
    shot(mp, '28-paypage')

    # sign in on the phone as the owner, then door, trainer and owner pages
    mp.goto(BASE + '/app/'); mp.wait_for_selector('.login .roles')
    step('phone sign-in: no sideways scroll', no_side_scroll(mp)); shot(mp, '29-phone-sign-in')
    mp.locator('.roles button', has_text='Owner').first.click(); mp.wait_for_selector('.pg')
    for path, sel, name in [('/app/#/door', '.door-card', 'door'), ('/app/#/trainer/tr-ishara', '.tv-top', 'trainer')] + \
                           [(f'/app/#/{x}', '.pg', x) for x in FIT]:
        mp.goto(BASE + path); mp.wait_for_selector(sel); mp.wait_for_timeout(300)
        step(f'phone {name}: no sideways scroll', no_side_scroll(mp))
        shot(mp, f'30-phone-{name}')

    # leave the demo as we found it
    page.goto(BASE + '/app/#/dashboard'); page.wait_for_selector('.demobar')
    page.locator('.demobar button', has_text='Reset').click(); page.wait_for_timeout(500)
    b.close()

print('\nERRORS:' if errors else '\nNo console/page errors.')
for e in errors[:30]:
    print(' ', e)
failed = [s for s in steps if not s[1]]
print(f'{len(steps) - len(failed)}/{len(steps)} steps passed.', 'FAILED:' if failed else '', [s[0] for s in failed])
sys.exit(1 if failed or errors else 0)
