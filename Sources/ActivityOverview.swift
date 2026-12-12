import SwiftUI

/// Se abre tocando «Esta semana» en Inicio: rachas, gráfico de semanas, calendario de calor y entrenos del día.
struct ActivityOverviewView: View {
    @EnvironmentObject var store: Store
    @State var metric = 0 // 0 entrenos, 1 volumen, 2 minutos
    @State var selectedBar: Int? = nil
    @State var day = Calendar.current.startOfDay(for: Date())

    let weeks = 12
    @State var monthOffset = 0
    let dayLetters = ["L", "M", "X", "J", "V", "S", "D"]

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

    /// Calendario de mes normal: los días entrenados van en un círculo de color con su número.
    func heatmap(byDay: [Date: [Workout]]) -> some View {
        let cal = store.calendar
        let today = cal.startOfDay(for: Date())
        let month = cal.date(byAdding: .month, value: monthOffset, to: cal.date(from: cal.dateComponents([.year, .month], from: today)) ?? today) ?? today
        let days = cal.range(of: .day, in: .month, for: month)?.count ?? 30
        let lead = (cal.component(.weekday, from: month) + 5) % 7 // lunes = 0
        let trained = (0..<days).filter { byDay[cal.date(byAdding: .day, value: $0, to: month) ?? month] != nil }.count
        let fmt = DateFormatter(); fmt.locale = Locale(identifier: "es"); fmt.dateFormat = "LLLL yyyy"
        let title = fmt.string(from: month)
        return VStack(spacing: 10) {
            HStack {
                Button { monthOffset -= 1 } label: { Image(systemName: "chevron.left").padding(8) }
                Spacer()
                VStack(spacing: 2) {
                    Text(title.capitalized).font(.headline)
                    Text(trained == 0 ? "Sin entrenos" : "\(trained) \(trained == 1 ? "día entrenado" : "días entrenados")")
                        .font(.caption).foregroundColor(.secondary)
                }
                Spacer()
                Button { monthOffset += 1 } label: { Image(systemName: "chevron.right").padding(8) }
                    .disabled(monthOffset >= 0)
            }
            .buttonStyle(.borderless)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 7), spacing: 6) {
                ForEach(0..<7, id: \.self) { i in
                    Text(dayLetters[i]).font(.caption2.bold()).foregroundColor(.secondary)
                }
                ForEach(0..<(lead + days), id: \.self) { i in
                    if i < lead {
                        Color.clear.frame(height: 34)
                    } else {
                        let d = cal.date(byAdding: .day, value: i - lead, to: month) ?? month
                        let n = byDay[d]?.count ?? 0
                        ZStack {
                            Circle().fill(n > 0 ? Color.brand : Color.clear)
                            if d == today { Circle().stroke(Color.brand, lineWidth: 2) }
                            if d == day { Circle().stroke(Color.primary, lineWidth: 2).padding(-3) }
                            Text("\(i - lead + 1)")
                                .font(.subheadline.weight(n > 0 ? .bold : .regular))
                                .foregroundColor(n > 0 ? .white : (d > today ? Color(.tertiaryLabel) : .primary))
                            if n > 1 {
                                Text("\(n)").font(.system(size: 9).bold()).foregroundColor(.brand)
                                    .padding(3).background(Circle().fill(Color(.systemBackground)))
                                    .offset(x: 13, y: -13)
                            }
                        }
                        .frame(width: 34, height: 34)
                        .contentShape(Rectangle())
                        .onTapGesture { if d <= today { day = d } }
                    }
                }
            }
            HStack(spacing: 14) {
                legendDot(fill: true, "Entrenaste")
                legendDot(fill: false, "Hoy")
                Text("2 = dos entrenos ese día").font(.caption2).foregroundColor(.secondary)
            }
        }
    }

    func legendDot(fill: Bool, _ text: String) -> some View {
        HStack(spacing: 4) {
            Circle().fill(fill ? Color.brand : .clear).overlay(Circle().stroke(Color.brand, lineWidth: fill ? 0 : 2)).frame(width: 12, height: 12)
            Text(text).font(.caption2).foregroundColor(.secondary)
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
