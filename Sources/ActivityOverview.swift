import SwiftUI

/// Se abre tocando «Esta semana» en Inicio: rachas, gráfico de semanas, calendario de calor y entrenos del día.
struct ActivityOverviewView: View {
    @EnvironmentObject var store: Store
    @State var metric = 0 // 0 entrenos, 1 volumen, 2 minutos
    @State var selectedBar: Int? = nil
    @State var day = Calendar.current.startOfDay(for: Date())

    let weeks = 12
    let heatWeeks = 16
    let dayLetters = ["L", "M", "M", "J", "V", "S", "D"]

    var body: some View {
        let cal = store.calendar
        let all = store.data.workouts
        let byDay = Dictionary(grouping: all) { cal.startOfDay(for: $0.start) }
        let stats = store.weeklyStats(weeks: weeks)
        List {
            Section {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 3), spacing: 12) {
                    tile("flame.fill", "\(store.weekStreak())", "racha (sem.)")
                    tile("trophy.fill", "\(bestStreak())", "mejor racha")
                    tile("dumbbell.fill", "\(all.count)", "entrenos")
                    tile("calendar", "\(thisMonth(all).count)", "este mes")
                    tile("clock.fill", Fmt.num((all.reduce(0) { $0 + $1.duration } / 3600 * 10).rounded() / 10), "horas")
                    tile("star.fill", favoriteDay(all), "día favorito")
                }
                .padding(.vertical, 6)
            }

            Section(header: Text("Últimas \(weeks) semanas")) {
                Picker("Métrica", selection: $metric) {
                    Text("Entrenos").tag(0)
                    Text("Volumen").tag(1)
                    Text("Minutos").tag(2)
                }
                .pickerStyle(.segmented)
                InteractiveBarChart(
                    values: stats.map { s in
                        switch metric {
                        case 1: return s.volume
                        case 2: return store.workouts(inWeekOf: s.start).reduce(0) { $0 + $1.duration } / 60
                        default: return Double(s.count)
                        }
                    },
                    labels: stats.map { Fmt.dayMonth($0.start) },
                    valueText: { metric == 1 ? "\(Fmt.int($0)) \(store.unit)" : Fmt.int($0) },
                    selected: $selectedBar)
                    .padding(.vertical, 6)
            }

            Section(header: Text("Calendario"), footer: Text("Toca un día para ver lo que entrenaste.")) {
                heatmap(byDay: byDay)
                    .padding(.vertical, 6)
            }

            let list = (byDay[day] ?? []).sorted { $0.start < $1.start }
            Section(header: Text(Fmt.shortDate(day))) {
                if list.isEmpty {
                    Text("Día de descanso 😴").foregroundColor(.secondary)
                }
                ForEach(list) { w in
                    NavigationLink(destination: WorkoutDetailView(workoutID: w.id)) {
                        WorkoutCard(workout: w)
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle("Actividad")
        .onChange(of: metric) { _ in selectedBar = nil }
    }

    func tile(_ icon: String, _ value: String, _ label: String) -> some View {
        VStack(spacing: 4) {
            Image(systemName: icon).foregroundColor(.brand)
            Text(value).font(.title3.bold()).lineLimit(1).minimumScaleFactor(0.6)
            Text(label).font(.caption2).foregroundColor(.secondary).lineLimit(1)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }

    /// Columnas = semanas (la última es la actual), filas = lunes..domingo.
    func heatmap(byDay: [Date: [Workout]]) -> some View {
        let cal = store.calendar
        let first = cal.date(byAdding: .weekOfYear, value: -(heatWeeks - 1), to: store.weekStart(Date())) ?? Date()
        let today = cal.startOfDay(for: Date())
        let maxCount = max(byDay.values.map(\.count).max() ?? 1, 1)
        return HStack(alignment: .top, spacing: 4) {
            VStack(spacing: 4) {
                ForEach(0..<7) { r in
                    Text(dayLetters[r]).font(.system(size: 9)).foregroundColor(.secondary).frame(height: 16)
                }
            }
            ForEach(0..<heatWeeks, id: \.self) { c in
                VStack(spacing: 4) {
                    ForEach(0..<7) { r in
                        let d = cal.date(byAdding: .day, value: c * 7 + r, to: first) ?? first
                        let n = byDay[d]?.count ?? 0
                        RoundedRectangle(cornerRadius: 3, style: .continuous)
                            .fill(n == 0 ? Color(.tertiarySystemFill) : Color.brand.opacity(0.45 + 0.55 * Double(n) / Double(maxCount)))
                            .frame(height: 16)
                            .overlay(RoundedRectangle(cornerRadius: 3).stroke(d == day ? Color.primary : .clear, lineWidth: 1.5))
                            .opacity(d > today ? 0.3 : 1)
                            .onTapGesture { if d <= today { day = d } }
                    }
                }
                .frame(maxWidth: .infinity)
            }
        }
    }

    func thisMonth(_ all: [Workout]) -> [Workout] {
        all.filter { store.calendar.isDate($0.start, equalTo: Date(), toGranularity: .month) }
    }

    func favoriteDay(_ all: [Workout]) -> String {
        guard !all.isEmpty else { return "—" }
        let names = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]
        let counts = Dictionary(grouping: all) { (store.calendar.component(.weekday, from: $0.start) + 5) % 7 }
        return names[counts.max { $0.value.count < $1.value.count }?.key ?? 0]
    }

    /// Mayor número de semanas seguidas con al menos un entreno.
    func bestStreak() -> Int {
        let weeksTrained = Set(store.data.workouts.map { store.weekStart($0.start) }).sorted()
        var best = 0, run = 0
        var prev: Date? = nil
        for w in weeksTrained {
            if let p = prev, store.calendar.date(byAdding: .weekOfYear, value: 1, to: p) == w { run += 1 } else { run = 1 }
            best = max(best, run)
            prev = w
        }
        return best
    }
}
