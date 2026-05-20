import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { useQuery } from "@tanstack/react-query";
import { getMonthlyPerformance } from "@/api/accounting";
import { useMemo } from "react";

export function SalesChart() {
  const { data: monthlyPerformance = [], isLoading } = useQuery({
    queryKey: ["monthlyPerformance"],
    queryFn: getMonthlyPerformance,
  });

  const chartData = useMemo(
    () =>
      monthlyPerformance.map((item) => ({
        name: item.month,
        مبيعات: item.sales,
        أرباح: item.profit,
      })),
    [monthlyPerformance]
  );

  return (
    <div className="glass-card rounded-xl p-6">
      <h3 className="text-lg font-semibold mb-6">تقرير المبيعات الشهري</h3>
      <div className="h-80">
        {isLoading ? (
          <div className="flex items-center justify-center h-full text-muted-foreground">
            جاري تحميل بيانات المبيعات...
          </div>
        ) : chartData.length === 0 ? (
          <div className="flex items-center justify-center h-full text-muted-foreground">
            لا توجد بيانات مبيعات لعرضها
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(217, 91%, 60%)" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="hsl(217, 91%, 60%)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorProfit" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(262, 83%, 58%)" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="hsl(262, 83%, 58%)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(220, 13%, 91%)" />
              <XAxis
                dataKey="name"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "hsl(220, 10%, 46%)", fontSize: 12 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: "hsl(220, 10%, 46%)", fontSize: 12 }}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "hsl(0, 0%, 100%)",
                  border: "1px solid hsl(220, 13%, 91%)",
                  borderRadius: "8px",
                  direction: "rtl",
                }}
              />
              <Area
                type="monotone"
                dataKey="مبيعات"
                stroke="hsl(217, 91%, 60%)"
                fillOpacity={1}
                fill="url(#colorSales)"
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="أرباح"
                stroke="hsl(262, 83%, 58%)"
                fillOpacity={1}
                fill="url(#colorProfit)"
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
