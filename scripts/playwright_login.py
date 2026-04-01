#!/usr/bin/env python3
import sys
import re
import os
import time

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    print("Playwright not installed. Falling back to default browser.")
    import webbrowser
    if len(sys.argv) > 1:
        webbrowser.open(sys.argv[1])
    sys.exit(0)

def main(url):
    # Parse username/password from tfvars
    tfvars_path = os.path.join(os.path.dirname(__file__), "..", "config", "terraform.tfvars")
    username = ""
    password = ""
    try:
        with open(tfvars_path) as f:
            content = f.read()
            u_match = re.search(r'btp_username\s*=\s*"([^"]+)"', content)
            p_match = re.search(r'btp_password\s*=\s*"([^"]+)"', content)
            if u_match: username = u_match.group(1)
            if p_match: password = p_match.group(1)
    except Exception as e:
        print(f"Error reading credentials: {e}")

    with sync_playwright() as p:
        # Launching headless=False so it's visible, but could be set to True later
        browser = p.chromium.launch(headless=False)
        context = browser.new_context()
        page = context.new_page()
        print(f"Playwright controlling login for URL: {url}")
        page.goto(url)
        
        try:
            # We wait a bit to observe what login screen appears
            page.wait_for_timeout(2000)
            
            # Common SAP ID form fields
            if page.locator('input[name="j_username"]').is_visible():
                if username:
                    page.fill('input[name="j_username"]', username)
                if password:
                    page.fill('input[name="j_password"]', password)
                page.click('button[type="submit"], button:has-text("Log On")')
                print("Filled default SAP ID login.")
            
            # Other variations like IAS
            elif page.locator('input[name="j_username"]').is_hidden() and page.locator('input[type="email"]').is_visible():
                if username:
                    page.fill('input[type="email"]', username)
                page.click('button[type="submit"]')
                page.wait_for_timeout(2000)
                if password and page.locator('input[type="password"]').is_visible():
                    page.fill('input[type="password"]', password)
                    page.click('button[type="submit"]')
                print("Filled IAS email/password login.")

            # Keep browser open to allow manual continuation if needed,
            # or wait until redirection to localhost completes.
            # Localhost is where kubelogin waits for the callback.
            print("Waiting for callback redirection...")
            try:
                page.wait_for_url("http://localhost:*", timeout=15000)
                print("Authentication callback complete.")
                page.wait_for_timeout(1000)
            except Exception:
                print("Did not detect redirect to localhost. Leaving open for 30s to finish manually.")
                page.wait_for_timeout(30000)

        except Exception as e:
            print(f"Playwright automation encountered an issue: {e}")
            page.wait_for_timeout(30000)
            
        finally:
            browser.close()

if __name__ == "__main__":
    if len(sys.argv) > 1:
        main(sys.argv[1])
    else:
        print("URL required as argument")
