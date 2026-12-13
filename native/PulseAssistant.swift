import Foundation
import FoundationModels

@main struct PulseAssistant {
    static func main() async {
        guard #available(macOS 26.0, *) else { print("unavailable"); return }
        let model = SystemLanguageModel.default
        guard model.availability == .available else { print("unavailable"); return }
        if CommandLine.arguments.contains("--status") { print("ready"); return }
        guard let prompt = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8) else { return }
        do {
            let session = LanguageModelSession(instructions: "Explain the supplied ledger summary in the user's language. Use only the supplied figures. Do not invent transactions. Say when the summary is insufficient. Do not recommend investments. Keep it short.")
            let response = try await session.respond(to: prompt)
            print(response.content)
        } catch {
            FileHandle.standardError.write(Data("Model unavailable for this request.".utf8))
            exit(1)
        }
    }
}
