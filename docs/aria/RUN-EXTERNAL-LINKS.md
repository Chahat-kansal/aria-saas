# RUN-EXTERNAL-LINKS: every page a customer, supplier or staff member reaches by link

(summary goes here at the end)

## How to repeat it

    INV_STAFF_SECRET=stub-inventory-secret-000000000000 STRIPE_SECRET_KEY=sk_test_stub TURBO=1 APP_PORT=3799 FAKE_PORT=54799 bash scripts/phone-pass/start.sh
    node scripts/external/look.mjs --shop liquor --w 384 --text /menu/sip-test      # picture, sideways scroll, faint words, small targets
    node scripts/external/flows.mjs menu store kiosk                                # the main job, with real presses, and the saved row
