import SwiftUI
import WidgetKit

/// The app's widget extension: everything Túruj shows outside its window. One extension and one app group for all of
/// them (agreed 22 Dec 2026 with the walk-tracking work): the Home Screen widget with the next trip here, the walk's
/// Live Activity added in its own file with one line below.
@main
struct TurujWidgets: WidgetBundle {
    var body: some Widget {
        NextTripWidget()
        TrailActivity()
    }
}
