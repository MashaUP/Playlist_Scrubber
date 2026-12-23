"""Prova dal browser: un utente vero, con clic veri, su Spotify e YouTube finti.

Uso: python test/e2e/prova.py [--immagini CARTELLA] [--app INDIRIZZO --finti INDIRIZZO]
Servono MongoDB e RabbitMQ accesi, e Playwright: pip install playwright && playwright install chromium
Con --app e --finti si prova un'app già accesa, per esempio quella di Docker, invece di avviarne una.
"""
import argparse
import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

RADICE = Path(__file__).resolve().parents[2]
SPOTIFY = "https://open.spotify.com/playlist/4uLU6hMCjMI75M1A2tKUQC?si=prova"
YOUTUBE = "https://www.youtube.com/playlist?list=PLprova0000000000000000000000000001"
PASSWORD = "una-password-di-prova"

opzioni = argparse.ArgumentParser()
opzioni.add_argument("--immagini", type=Path)
opzioni.add_argument("--app")
opzioni.add_argument("--finti")
scelte = opzioni.parse_args()
immagini, base, finti = scelte.immagini, scelte.app, scelte.finti

processo = None
if not base:
    processo = subprocess.Popen(["node", "test/e2e/avvia.js"], cwd=RADICE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    for riga in processo.stdout:
        print(riga, end="")
        if riga.startswith("PRONTO"):
            _, base, finti = riga.split()
            break
    else:
        sys.exit("L'app non è partita")

passati = 0


def fatto(testo):
    global passati
    passati += 1
    print(f"ok {passati} - {testo}")


def comanda(**dati):
    urllib.request.urlopen(urllib.request.Request(f"{finti}/comandi", json.dumps(dati).encode(), method="POST"))


def foto(pagina, nome):
    if immagini:
        immagini.mkdir(parents=True, exist_ok=True)
        pagina.screenshot(path=immagini / f"{nome}.png")


def giro(browser):
    comanda(azzera=True)
    contesto = browser.new_context(viewport={"width": 1100, "height": 860}, locale="it-IT", ignore_https_errors=True)
    p = contesto.new_page()
    errori = []
    p.on("pageerror", lambda e: errori.append(str(e)))
    p.on("console", lambda m: errori.append(m.text) if m.type == "error" else None)
    richieste = p.locator(".pulizie > li")

    p.goto(base)
    foto(p, "benvenuto")
    p.get_by_role("main").get_by_role("link", name="Crea un account").click()
    p.get_by_label("Nome utente").fill("visitatore")
    p.get_by_label("Password").fill(PASSWORD)
    p.get_by_role("button", name="Crea l'account").click()
    expect(p.get_by_role("status")).to_contain_text("Account creato")
    expect(p.locator(".vuoto")).to_contain_text("Ancora nessuna")
    fatto("iscrizione e pagina vuota")

    p.get_by_role("link", name="Collega Spotify").click()
    expect(p.get_by_role("status")).to_have_text("Spotify collegato.")
    p.get_by_role("link", name="Collega YouTube").click()
    expect(p.get_by_role("status")).to_have_text("YouTube collegato.")
    fatto("collegamento con Spotify e YouTube")

    spotify = p.get_by_role("region", name="Spotify")
    spotify.get_by_label("Link della playlist").fill("https://open.spotify.com/track/1")
    spotify.get_by_role("button", name="Mostra che cosa è sparito").click()
    expect(p.get_by_role("alert")).to_contain_text("non sembra il link")
    fatto("un link sbagliato viene spiegato")

    comanda(ritardo=700)
    spotify.get_by_label("Link della playlist").fill(SPOTIFY)
    spotify.get_by_role("button", name="Mostra che cosa è sparito").click()
    expect(richieste.first.locator(".stato")).to_have_text(re.compile("in coda|in corso"))
    expect(richieste.first.locator(".stato")).to_have_text("anteprima", timeout=15000)
    expect(richieste.first).to_contain_text("84 voci controllate: 3 non sono più disponibili.")
    comanda(ritardo=0)
    fatto("l'anteprima arriva da sola, senza ricaricare la pagina")

    richieste.first.locator("summary").click()
    expect(richieste.first.locator("ol li")).to_have_count(3)
    foto(p, "anteprima")
    richieste.first.get_by_role("button", name="Togli 3 voci").click()
    expect(richieste.first).to_contain_text("84 voci controllate: 3 tolte.", timeout=15000)
    expect(p.get_by_role("button", name=re.compile("Togli 3 voci"))).to_have_count(0)
    fatto("conferma dall'anteprima: le tre voci sono state tolte")

    youtube = p.get_by_role("region", name="YouTube")
    youtube.get_by_label("Link della playlist").fill(YOUTUBE)
    youtube.get_by_role("button", name="Togli subito").click()
    expect(richieste.first).to_contain_text("60 voci controllate: 2 tolte.", timeout=15000)
    richieste.first.locator("summary").click()
    foto(p, "risultato")
    fatto("YouTube: due video tolti senza anteprima")

    comanda(guasti=[{"rotta": "GET /spotify/v1/playlists", "stato": 429, "intestazioni": {"Retry-After": "7200"}}])
    spotify.get_by_label("Link della playlist").fill(SPOTIFY)
    spotify.get_by_role("button", name="Togli subito").click()
    expect(richieste.first).to_contain_text("Spotify chiede di aspettare: riprova più tardi.", timeout=15000)
    expect(richieste.first.locator(".stato")).to_have_text("fallita")
    fatto("un errore del servizio si legge nella pagina")

    p.get_by_role("link", name="Stato e aggiornamenti").click()
    p.get_by_role("button", name="Cerca aggiornamento").click()
    expect(p.get_by_role("status").first).to_contain_text("È uscita la versione 9.9.9")
    contesto.grant_permissions(["clipboard-read", "clipboard-write"])
    p.get_by_role("button", name="Copia il report").click()
    expect(p.locator("#copiato")).to_have_text("Copiato.")
    copiato = p.evaluate("navigator.clipboard.readText()")
    assert re.search(r"lavoratori \d", copiato) and "Browser: " in copiato and "visitatore" not in copiato, copiato
    fatto("aggiornamento trovato e report copiato")

    p.get_by_role("link", name="Account").click()
    p.get_by_role("button", name="Scollega Spotify").click()
    expect(p.get_by_role("status")).to_contain_text("Spotify scollegato")
    p.get_by_role("button", name="Esci").click()
    p.get_by_role("banner").get_by_role("link", name="Accedi").click()
    p.get_by_label("Nome utente").fill("visitatore")
    p.get_by_label("Password").fill("sbagliata")
    p.get_by_role("main").get_by_role("button", name="Accedi").click()
    expect(p.get_by_role("alert")).to_have_text("Nome utente o password sbagliati.")
    p.get_by_label("Password").fill(PASSWORD)
    p.get_by_role("main").get_by_role("button", name="Accedi").click()
    expect(p.get_by_role("link", name="Collega Spotify")).to_be_visible()
    fatto("scollegamento, uscita, password sbagliata e rientro")

    for larghezza in (320, 375, 768, 1920):
        p.set_viewport_size({"width": larghezza, "height": 800})
        for percorso in ("/", "/user/data", "/stato", "/api-docs", "/non-esiste"):
            p.goto(base + percorso)
            assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"{percorso} sborda a {larghezza} px"
    fatto("nessuna pagina sborda, da 320 a 1920 px")

    p.goto(f"{base}/user/data")
    p.get_by_label("Conferma con la password").fill(PASSWORD)
    p.get_by_role("button", name="Elimina l'account").click()
    expect(p.get_by_role("main").get_by_role("link", name="Crea un account")).to_be_visible()
    fatto("account eliminato")

    # Gli unici errori attesi sono le risposte volute: 401 per la password sbagliata e 404 per la pagina che non esiste.
    inattesi = [e for e in errori if "401" not in e and "404" not in e]
    assert not inattesi, inattesi
    fatto("nessun errore nella console del browser")


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        giro(browser)
        browser.close()
    print(f"Superate tutte le {passati} prove")
finally:
    if processo:
        processo.terminate()
        processo.wait(timeout=30)
