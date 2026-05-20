import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip } from "recharts";
import { useQuery } from "@tanstack/react-query";
import { getInventorySummary } from "@/api/accounting";
import { useMemo } from "react";

const COLORS = ["hsl(217, 91%, 60%)", "hsl(262, 83%, 58%)", "hsl(142, 76%, 36%)", "hsl(24, 95%, 53%)", "hsl(199, 89%, 48%)"];

export function InventoryDistribution() {
  const { data: inventory = [], isLoading } = useQuery({
    queryKey: ["inventorySummary"],
    queryFn: () => getInventorySummary("all"),
  });

  const data = useMemo(() => {
    const grouped = inventory.reduce<Record<string, number>>((acc, item) => {
      const key = item.category || "غير مصنف";
      acc[key] = (acc[key] || 0) + item.totalValue;
      return acc;
    }, {});

    return Object.entries(grouped).map(([name, value]) => ({ name, value }));
  }, [inventory]);

  return (
    <div className="glass-card rounded-xl p-6">
      <h3 className="text-lg font-semibold mb-6">توزيع المخزون حسب الفئات</h3>
      <div className="h-72">
        {isLoading ? (
          <div className="flex items-center justify-center h-full text-muted-foreground">
            جاري تحميل بيانات المخزون...
          </div>
        ) : data.length === 0 ? (
          <div className="flex items-center justify-center h-full text-muted-foreground">
            لا توجد بيانات مخزون لعرضها
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={data}
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={90}
                paddingAngle={5}
                dataKey="value"
              >
                {data.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: "hsl(0, 0%, 100%)",
                  border: "1px solid hsl(220, 13%, 91%)",
                  borderRadius: "8px",
                  direction: "rtl",
                }}
              />
              <Legend
                verticalAlign="bottom"
                height={36}
                formatter={(value) => <span className="text-foreground text-sm">{value}</span>}
              />
            </PieChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
