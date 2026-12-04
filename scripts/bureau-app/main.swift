// Le Bureau des agents, dans sa propre fenêtre macOS.
//
// Rien à installer côté utilisateur : ce programme n'utilise que AppKit et WebKit, qui font partie de macOS.
// Il lance le serveur du Bureau (npm run build, puis node server/index.ts), affiche la page dans une fenêtre,
// et propose les boutons Vérifier et Mettre à jour (scripts/mise-a-jour.py, Python fourni avec macOS).
// Quitter l'application arrête le serveur qu'elle a lancé.

import AppKit
import WebKit

let port = 4848
let urlBureau = URL(string: "http://localhost:\(port)/")!

// Chemin du dépôt, écrit à la création de l'application (scripts/creer-app-mac.sh)
let racine: String = {
    let fichier = Bundle.main.url(forResource: "racine", withExtension: "txt")
    let texte = fichier.flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
    return texte.trimmingCharacters(in: .whitespacesAndNewlines)
}()

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, NSToolbarDelegate {
    var fenetre: NSWindow!
    var web: WKWebView!
    var etiquette: NSTextField!
    var serveur: Process?          // présent seulement si cette application a lancé le serveur
    var tubes: [Pipe] = []         // gardés en vie : un tube libéré ferme la sortie du processus
    var boutonsToolbar: [NSToolbarItem.Identifier: NSToolbarItem] = [:]

    func applicationDidFinishLaunching(_ notification: Notification) {
        fenetre = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1280, height: 840),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        fenetre.title = "Le Bureau des agents"
        fenetre.center()
        fenetre.minSize = NSSize(width: 900, height: 600)

        let barre = NSToolbar(identifier: "barre")
        barre.delegate = self
        barre.displayMode = .iconAndLabel
        fenetre.toolbar = barre

        let config = WKWebViewConfiguration()
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self   // sans cela, WebKit refuse le micro (dictée) sans rien afficher
        web.autoresizingMask = [.width, .height]

        etiquette = NSTextField(wrappingLabelWithString: "Démarrage du Bureau…\n\nSi macOS demande l’accès au dossier Documents, clique sur Autoriser.")
        etiquette.font = .systemFont(ofSize: 15)
        etiquette.alignment = .center
        etiquette.frame = fenetre.contentView!.bounds
        etiquette.autoresizingMask = [.width, .height]

        fenetre.contentView = etiquette
        NSApp.activate(ignoringOtherApps: true)
        fenetre.makeKeyAndOrderFront(nil)

        demarrerServeurSiBesoin()
        attendreEtAfficher()
    }

    // Le serveur tourne déjà ailleurs ? On ne le lance pas, et on ne l'arrêtera pas.
    func demarrerServeurSiBesoin() {
        if estLibre(port) == false { return }
        // Étape 1 : construire l'interface, puis étape 2 : lancer le serveur. Toute la sortie va dans le journal.
        DispatchQueue.global(qos: .userInitiated).async {
            let construction = self.executer(self.node, [racine + "/node_modules/vite/bin/vite.js", "build", "--logLevel", "warn"])
            guard construction == 0 else {
                DispatchQueue.main.async { self.etiquette.stringValue = "Construction du Bureau impossible. Journal : \(self.journalURL().path)" }
                return
            }
            DispatchQueue.main.async {
                self.serveur = self.lancerEnArrierePlan(self.node, ["server/index.ts"])
            }
        }
    }

    // Node.js : chemin écrit à la création de l'application (scripts/creer-app-mac.sh)
    var node: String {
        let fichier = Bundle.main.url(forResource: "node", withExtension: "txt")
        return (fichier.flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? "/usr/local/bin/node")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // Lance un programme et attend sa fin ; renvoie son code de sortie
    func executer(_ programme: String, _ arguments: [String]) -> Int32 {
        let processus = creerProcessus(programme, arguments)
        do { try processus.run() } catch { return -1 }
        processus.waitUntilExit()
        return processus.terminationStatus
    }

    // Lance un programme en arrière-plan (le serveur), sans attendre
    func lancerEnArrierePlan(_ programme: String, _ arguments: [String]) -> Process? {
        let processus = creerProcessus(programme, arguments)
        do { try processus.run(); return processus } catch {
            etiquette.stringValue = "Impossible de lancer le Bureau : \(error.localizedDescription)"
            return nil
        }
    }

    // Processus avec sortie dirigée vers le journal (par un tube, lu ici)
    func creerProcessus(_ programme: String, _ arguments: [String]) -> Process {
        let processus = Process()
        processus.executableURL = URL(fileURLWithPath: programme)
        processus.arguments = arguments
        processus.currentDirectoryURL = URL(fileURLWithPath: racine)
        processus.standardInput = FileHandle.nullDevice
        let tube = Pipe()
        tubes.append(tube)
        processus.standardOutput = FileHandle.nullDevice
        processus.standardError = FileHandle.nullDevice
        let journal = journalURL()
        if !FileManager.default.fileExists(atPath: journal.path) {
            FileManager.default.createFile(atPath: journal.path, contents: nil)
        }
        tube.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            if data.isEmpty { handle.readabilityHandler = nil; return }
            if let sortie = try? FileHandle(forWritingTo: journal) {
                sortie.seekToEndOfFile()
                sortie.write(data)
                try? sortie.close()
            }
        }
        return processus
    }

    // Attend que le serveur réponde, puis charge la page
    func attendreEtAfficher(essais: Int = 0) {
        var requete = URLRequest(url: urlBureau)
        requete.timeoutInterval = 2
        URLSession.shared.dataTask(with: requete) { _, reponse, _ in
            DispatchQueue.main.async {
                if (reponse as? HTTPURLResponse)?.statusCode == 200 {
                    self.fenetre.contentView = self.web
                    self.web.load(URLRequest(url: urlBureau))
                } else if essais < 180 {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.attendreEtAfficher(essais: essais + 1) }
                } else {
                    self.etiquette.stringValue = "Le Bureau ne répond pas. Journal : \(self.journalURL().path)"
                }
            }
        }.resume()
    }

    // Vérifier / Mettre à jour : lance scripts/mise-a-jour.py et affiche sa réponse
    func lancerMiseAJour(_ mode: String) {
        let script = racine + "/scripts/mise-a-jour.py"
        let processus = Process()
        processus.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        processus.arguments = [script, "--texte", mode]
        processus.currentDirectoryURL = URL(fileURLWithPath: racine)
        let sortie = Pipe()
        processus.standardOutput = sortie
        processus.standardError = sortie
        processus.terminationHandler = { _ in
            let texte = String(data: sortie.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
            DispatchQueue.main.async {
                let alerte = NSAlert()
                alerte.messageText = mode == "maj" ? "Mise à jour" : "Vérification"
                alerte.informativeText = texte.trimmingCharacters(in: .whitespacesAndNewlines)
                alerte.runModal()
            }
        }
        try? processus.run()
    }

    func journalURL() -> URL {
        let dossier = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs")
        try? FileManager.default.createDirectory(at: dossier, withIntermediateDirectories: true)
        return dossier.appendingPathComponent("BureauDesAgents.log")
    }

    // Quitter l'application arrête le serveur qu'elle a lancé
    func applicationWillTerminate(_ notification: Notification) {
        if let serveur = serveur, serveur.isRunning {
            serveur.terminate()
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    // Le micro (dictée) : seul le Bureau local le demande. macOS demande encore l'accès une fois, à la première dictée.
    @available(macOS 12.0, *)
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let local = origin.host == "localhost" || origin.host == "127.0.0.1"
        decisionHandler(local ? .grant : .deny)
    }

    // Barre d'outils
    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [.flexibleSpace, .init("verifier"), .init("maj")]
    }

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [.flexibleSpace, .init("verifier"), .init("maj")]
    }

    func toolbar(_ toolbar: NSToolbar, itemForItemIdentifier identifier: NSToolbarItem.Identifier, willBeInsertedIntoToolbar flag: Bool) -> NSToolbarItem? {
        let item = NSToolbarItem(itemIdentifier: identifier)
        switch identifier.rawValue {
        case "verifier":
            item.label = "Vérifier"
            item.image = NSImage(systemSymbolName: "arrow.triangle.2.circlepath", accessibilityDescription: nil)
            item.target = self
            item.action = #selector(verifier)
        case "maj":
            item.label = "Mettre à jour"
            item.image = NSImage(systemSymbolName: "arrow.down.circle", accessibilityDescription: nil)
            item.target = self
            item.action = #selector(mettreAJour)
        default:
            return nil
        }
        return item
    }

    @objc func verifier() { lancerMiseAJour("verifier") }
    @objc func mettreAJour() { lancerMiseAJour("maj") }
}

// Port libre ? (true = libre)
// Écrit une ligne dans le journal (diagnostic)
func journaliser(_ texte: String) {
    let dossier = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs")
    try? FileManager.default.createDirectory(at: dossier, withIntermediateDirectories: true)
    let fichier = dossier.appendingPathComponent("BureauDesAgents.log")
    let ligne = "[app] \(texte)\n"
    if !FileManager.default.fileExists(atPath: fichier.path) { FileManager.default.createFile(atPath: fichier.path, contents: nil) }
    if let h = try? FileHandle(forWritingTo: fichier) { h.seekToEndOfFile(); h.write(ligne.data(using: .utf8)!); try? h.close() }
}

func estLibre(_ port: Int) -> Bool {
    let sock = socket(AF_INET, SOCK_STREAM, 0)
    defer { close(sock) }
    var adresse = sockaddr_in()
    adresse.sin_family = sa_family_t(AF_INET)
    adresse.sin_port = in_port_t(port).bigEndian
    adresse.sin_addr.s_addr = inet_addr("127.0.0.1")
    let ok = withUnsafePointer(to: &adresse) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(sock, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
    }
    return ok != 0
}

let app = NSApplication.shared
let delegue = AppDelegate()
app.delegate = delegue
app.setActivationPolicy(.regular)
app.run()
