import Foundation

/// Recorded walks on this phone: for each one a small JSON file (TrackMeta) and a points file.
/// Points are appended as they come, so a walk survives the app being closed mid-way.
final class TrackStore {
    let folder: URL

    init(folder: URL? = nil) {
        let base = folder ?? FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("tracks", isDirectory: true)
        self.folder = base
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
    }

    private func metaFile(_ id: String) -> URL { folder.appendingPathComponent("\(id).json") }
    private func pointsFile(_ id: String) -> URL { folder.appendingPathComponent("\(id).csv") }

    /// Ids come from the page: never let one name a file outside the folder.
    static func valid(_ id: String) -> Bool {
        !id.isEmpty && id.count <= 64 && id.allSatisfy { $0.isLetter || $0.isNumber || $0 == "-" }
    }

    func write(_ meta: TrackMeta) {
        guard let data = try? JSONEncoder().encode(meta) else { return }
        try? data.write(to: metaFile(meta.id), options: .atomic)
    }

    func append(_ point: TrackPoint, to id: String) {
        let line = Data((point.line + "\n").utf8)
        let file = pointsFile(id)
        if let handle = try? FileHandle(forWritingTo: file) {
            defer { try? handle.close() }
            _ = try? handle.seekToEnd()
            try? handle.write(contentsOf: line)
        } else {
            try? line.write(to: file)
        }
    }

    func meta(_ id: String) -> TrackMeta? {
        guard Self.valid(id), let data = try? Data(contentsOf: metaFile(id)) else { return nil }
        return try? JSONDecoder().decode(TrackMeta.self, from: data)
    }

    func points(_ id: String) -> [TrackPoint] {
        guard Self.valid(id), let text = try? String(contentsOf: pointsFile(id), encoding: .utf8) else { return [] }
        return text.split(separator: "\n").compactMap { TrackPoint(line: String($0)) }
    }

    /// Newest first.
    func all() -> [TrackMeta] {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return files.filter { $0.pathExtension == "json" }
            .compactMap { meta($0.deletingPathExtension().lastPathComponent) }
            .sorted { $0.startedAt > $1.startedAt }
    }

    func delete(_ id: String) {
        guard Self.valid(id) else { return }
        try? FileManager.default.removeItem(at: metaFile(id))
        try? FileManager.default.removeItem(at: pointsFile(id))
    }

    /// The walk as a GPX file in the temporary folder, ready for the share sheet.
    func gpxFile(_ id: String) -> URL? {
        guard let meta = meta(id) else { return nil }
        let pts = points(id)
        guard !pts.isEmpty else { return nil }
        let name = GPX.fileName(name: meta.name, startedAt: Date(timeIntervalSince1970: meta.startedAt / 1000))
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do {
            try GPX.document(name: meta.name, points: pts).write(to: file, atomically: true, encoding: .utf8)
            return file
        } catch {
            return nil
        }
    }

    /// A walk left open (the app was closed while recording) ends at its last point. Walks with under two points are dropped.
    func closeUnfinished(except running: String? = nil) {
        for var m in all() where m.endedAt == nil && m.id != running {
            let pts = points(m.id)
            guard pts.count >= 2, let last = pts.last else {
                delete(m.id)
                continue
            }
            m.endedAt = last.time * 1000
            m.points = pts.count
            m.distanceM = TrackMath.length(pts)
            m.ascentM = TrackMath.ascent(pts)
            write(m)
        }
    }
}
