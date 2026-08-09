#if canImport(XCTest)
import Foundation
import XCTest
@testable import RenderHost

final class WidgetHostSessionStopIntentTests: XCTestCase {
    func testStopIntentArtifactContainsOnlyLifecycleFacts() throws {
        let workspaceURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("render-stop-intent-\(UUID().uuidString)")
        let metadataURL = workspaceURL.appendingPathComponent(".render/metadata.json")
        try FileManager.default.createDirectory(
            at: metadataURL.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        let originalMetadata = Data(#"{"status":"running","running":true}"#.utf8)
        try originalMetadata.write(to: metadataURL)
        defer { try? FileManager.default.removeItem(at: workspaceURL) }

        try WidgetHostSession.writeStopIntent(
            workspace: workspaceURL.path,
            requestedAt: Date(timeIntervalSince1970: 0),
            processId: 4321
        )

        let intentURL = workspaceURL.appendingPathComponent(".render/runtime/stop-intent.json")
        let intent = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(contentsOf: intentURL)) as? [String: Any]
        )
        XCTAssertEqual(Set(intent.keys), Set(["schemaVersion", "event", "requestedAt", "processId"]))
        XCTAssertEqual(intent["schemaVersion"] as? Int, 1)
        XCTAssertEqual(intent["event"] as? String, "widget.stop.requested")
        XCTAssertEqual(intent["requestedAt"] as? String, "1970-01-01T00:00:00Z")
        XCTAssertEqual(intent["processId"] as? Int, 4321)
        XCTAssertEqual(try Data(contentsOf: metadataURL), originalMetadata)
    }
}
#endif
