import { useState } from "react";
import { Bell, AlertTriangle, Clock, Package, DollarSign, Check, X, Warehouse, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLanguage } from "@/contexts/LanguageContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getNotifications, markNotificationRead, markAllNotificationsRead, deleteNotification as apiDeleteNotification } from "@/api/notifications";
import { getProducts } from "@/api/products";
import { getEmployeeWarehouses } from "@/api/employeeWarehouses";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";

const FALLBACK_MIN_STOCK = 2;

export default function Notifications() {
  const { t } = useLanguage();
  const { toast } = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState("all");
  const isAdmin = user?.role === "admin" || user?.role === "مدير النظام";

  const { data: notifications = [], isLoading } = useQuery({
    queryKey: ['notifications', user?.id, isAdmin],
    queryFn: () => getNotifications({ employeeId: isAdmin ? undefined : user?.id, isAdmin }),
    enabled: !!user,
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: getProducts,
  });

  const { data: warehouses = [] } = useQuery({
    queryKey: ['employeeWarehouses', isAdmin ? 'all' : 'employee', user?.id],
    queryFn: () => getEmployeeWarehouses(isAdmin ? undefined : user?.id),
    enabled: !!user?.id,
  });

  const warehouseLowStock = isAdmin
    ? products.filter((p) => {
        const min = Number(p.minStock) || 0;
        const stock = Number(p.stock) || 0;
        return min > 0 && stock <= min;
      })
    : [];

  const productMinStockMap = Object.fromEntries(
    products.map((p: any) => [String(p.id), Number(p.minStock) || 0])
  );

  const relevantWarehouses = isAdmin
    ? warehouses
    : warehouses.filter((w: any) => String(w.id) === String(user?.id));

  const employeeLowStock: { name: string; items: { name: string; qty: number }[] }[] = [];
  relevantWarehouses.forEach((wh: any) => {
    const items = (wh.products || []).filter((p: any) => {
      if (p.status === "sold") return false;
      const qty = Number(p.quantity) || 0;
      if (qty <= 0) return false;
      const min = productMinStockMap[String(p.productId)] ?? FALLBACK_MIN_STOCK;
      return min > 0 && qty <= min;
    });
    if (items.length > 0) {
      employeeLowStock.push({
        name: wh.nameAr || wh.nameEn || wh.employeeName || "—",
        items: items.map((p: any) => ({
          name: p.nameAr || p.nameEn || p.productName || p.name || "—",
          qty: p.quantity ?? 0,
        })),
      });
    }
  });

  const markReadMutation = useMutation({
    mutationFn: markNotificationRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (error) => {
      console.error(error);
      toast({
        title: t("خطأ", "Error"),
        description: error instanceof Error ? error.message : t("حدث خطأ أثناء تحديث الإشعار", "Error updating notification"),
        variant: "destructive",
      });
    }
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => markAllNotificationsRead({ employeeId: isAdmin ? undefined : user?.id, isAdmin }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      toast({
        title: t("تم بنجاح", "Success"),
        description: t("تم تحديد جميع الإشعارات كمقروءة", "All notifications marked as read"),
      });
    },
    onError: (error) => {
      console.error(error);
      toast({
        title: t("خطأ", "Error"),
        description: error instanceof Error ? error.message : t("حدث خطأ أثناء تحديث الإشعارات", "Error updating notifications"),
        variant: "destructive",
      });
    }
  });

  const deleteMutation = useMutation({
    mutationFn: apiDeleteNotification,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      toast({
        title: t("تم الحذف", "Deleted"),
        description: t("تم حذف الإشعار بنجاح", "Notification deleted successfully"),
      });
    },
    onError: (error) => {
      console.error(error);
      toast({
        title: t("خطأ", "Error"),
        description: error instanceof Error ? error.message : t("حدث خطأ أثناء حذف الإشعار", "Error deleting notification"),
        variant: "destructive",
      });
    }
  });

  const unreadCount = notifications.filter(n => !n.isRead).length;
  const paymentDueCount = notifications.filter(n => n.type === "payment_due" && !n.isRead).length;
  const lowStockCount = notifications.filter(n => n.type === "low_stock" && !n.isRead).length;

  const filteredNotifications = notifications.filter(n => {
    if (activeTab === "all") return true;
    if (activeTab === "unread") return !n.isRead;
    // تبويبات التنبيه: غير المقروء فقط (الخادم يحذف السجل عند «مقروء» فيختفي من «الكل» أيضاً)
    if (activeTab === "payment") return n.type === "payment_due" && !n.isRead;
    if (activeTab === "stock") return n.type === "low_stock" && !n.isRead;
    return true;
  });

  const markAsRead = (id: string) => {
    markReadMutation.mutate(id);
  };

  const markAllAsRead = () => {
    markAllReadMutation.mutate();
  };

  const deleteNotification = (id: string) => {
    deleteMutation.mutate(id);
  };

  const getIcon = (type: string) => {
    switch (type) {
      case "payment_due":
        return <DollarSign size={20} />;
      case "low_stock":
        return <Package size={20} />;
      default:
        return <Bell size={20} />;
    }
  };

  const getIconBg = (type: string, priority: string) => {
    if (priority === "high") return "bg-destructive/10 text-destructive";
    if (type === "payment_due") return "bg-warning/10 text-warning";
    if (type === "low_stock") return "bg-accent/10 text-accent";
    return "bg-primary/10 text-primary";
  };

  const priorityColors: Record<string, string> = {
    high: "bg-destructive/10 text-destructive border-destructive/20",
    medium: "bg-warning/10 text-warning border-warning/20",
    low: "bg-muted text-muted-foreground border-muted",
  };

  const getPriorityLabel = (priority: string) => {
    switch (priority) {
      case "high": return t("عاجل", "Urgent");
      case "medium": return t("متوسط", "Medium");
      default: return t("عادي", "Normal");
    }
  };

  if (isLoading) {
    return <div className="p-8 text-center">{t("جاري التحميل...", "Loading...")}</div>;
  }

  return (
    <div className="app-page-root">
      {/* Animated Background */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="absolute top-20 right-10 w-72 h-72 bg-yellow-500/5 rounded-full blur-3xl animate-pulse" />
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-amber-300/5 rounded-full blur-3xl animate-pulse animation-delay-200" />
      </div>
      
      <div className="space-y-6 animate-fade-in">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="p-4 rounded-2xl bg-gradient-to-br from-yellow-500 to-amber-300 shadow-lg relative group">
              <div className="absolute inset-0 rounded-2xl bg-gradient-to-br from-white/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
              <Bell size={28} className="text-white relative z-10" />
              <div className="absolute -inset-1 rounded-2xl bg-gradient-to-br from-yellow-500 to-amber-300 opacity-30 blur-lg -z-10" />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-foreground animate-slide-in-right">
                {t("الإشعارات", "Notifications")}
              </h1>
              <p className="text-muted-foreground mt-1 animate-slide-in-right animation-delay-100">
                {t("متابعة التنبيهات والتذكيرات", "Track alerts and reminders")}
              </p>
            </div>
          </div>
        
        {unreadCount > 0 && (
          <Button variant="outline" onClick={markAllAsRead}>
            <Check size={18} className="ml-2" />
            {t("تحديد الكل كمقروء", "Mark all as read")}
          </Button>
        )}
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("إجمالي الإشعارات", "Total Notifications")}</p>
              <p className="text-2xl font-bold mt-1">{notifications.length}</p>
            </div>
            <div className="p-3 rounded-xl bg-primary/10 text-primary">
              <Bell size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("غير مقروءة", "Unread")}</p>
              <p className="text-2xl font-bold mt-1">{unreadCount}</p>
            </div>
            <div className="p-3 rounded-xl bg-accent/10 text-accent">
              <AlertTriangle size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("مواعيد استحقاق", "Payment Due")}</p>
              <p className="text-2xl font-bold mt-1">{paymentDueCount}</p>
            </div>
            <div className="p-3 rounded-xl bg-warning/10 text-warning">
              <Clock size={24} />
            </div>
          </div>
        </div>
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("تنبيهات المخزون", "Stock Alerts")}</p>
              <p className="text-2xl font-bold mt-1">{lowStockCount}</p>
            </div>
            <div className="p-3 rounded-xl bg-destructive/10 text-destructive">
              <Package size={24} />
            </div>
          </div>
        </div>
      </div>

      {/* Live Stock Alerts */}
      {(warehouseLowStock.length > 0 || employeeLowStock.length > 0) && (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <AlertTriangle size={20} className="text-destructive" />
            {t("تنبيهات المخزون الحية", "Live Stock Alerts")}
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {isAdmin && warehouseLowStock.length > 0 && (
              <div className="glass-card rounded-xl p-5">
                <div className="flex items-center gap-2 mb-3">
                  <Warehouse size={20} className="text-muted-foreground" />
                  <span className="font-medium">{t("المستودع الرئيسي", "Main Warehouse")}</span>
                  <Badge variant="destructive">{warehouseLowStock.length}</Badge>
                </div>
                <ul className="space-y-2 text-sm">
                  {warehouseLowStock.map((p: any) => (
                    <li key={p.id} className="flex justify-between">
                      <span>{p.nameAr || p.nameEn || p.name}</span>
                      <span className="text-destructive font-medium">
                        {p.stock ?? 0} / {(p.minStock ?? 0)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {employeeLowStock.map((wh, idx) => (
              <div key={idx} className="glass-card rounded-xl p-5">
                <div className="flex items-center gap-2 mb-3">
                  <User size={20} className="text-muted-foreground" />
                  <span className="font-medium">{wh.name}</span>
                  <Badge variant="destructive">{wh.items.length}</Badge>
                </div>
                <ul className="space-y-2 text-sm">
                  {wh.items.map((item, i) => (
                    <li key={i} className="flex justify-between">
                      <span>{item.name}</span>
                      <span className="text-destructive font-medium">{item.qty}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="w-full md:w-auto">
          <TabsTrigger value="all" className="flex-1 md:flex-none">
            {t("الكل", "All")}
            <Badge variant="secondary" className="mr-2">{notifications.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="unread" className="flex-1 md:flex-none">
            {t("غير مقروء", "Unread")}
            {unreadCount > 0 && <Badge className="mr-2 bg-destructive">{unreadCount}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="payment" className="flex-1 md:flex-none">
            {t("الاستحقاقات", "Payments")}
            {paymentDueCount > 0 && (
              <Badge className="mr-2 bg-warning text-warning-foreground">{paymentDueCount}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="stock" className="flex-1 md:flex-none">
            {t("المخزون", "Stock")}
            {lowStockCount > 0 && (
              <Badge className="mr-2 bg-destructive">{lowStockCount}</Badge>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value={activeTab} className="mt-6">
          <div className="space-y-4">
            {filteredNotifications.length === 0 ? (
              <div className="text-center py-16">
                <Bell className="mx-auto text-muted-foreground mb-4" size={64} />
                <h3 className="text-xl font-semibold text-foreground">{t("لا توجد إشعارات", "No Notifications")}</h3>
                <p className="text-muted-foreground mt-2">{t("لا توجد إشعارات في هذا القسم", "No notifications in this section")}</p>
              </div>
            ) : (
              filteredNotifications.map((notification) => (
                <div 
                  key={notification.id} 
                  role={notification.isRead ? undefined : "button"}
                  tabIndex={notification.isRead ? undefined : 0}
                  onClick={() => {
                    if (!notification.isRead) markAsRead(notification.id);
                  }}
                  onKeyDown={(e) => {
                    if (!notification.isRead && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      markAsRead(notification.id);
                    }
                  }}
                  className={`glass-card rounded-xl p-5 transition-all duration-200 ${
                    notification.isRead 
                      ? 'opacity-75 bg-muted/30 border border-border/50' 
                      : 'border-r-4 border-r-primary cursor-pointer hover:bg-muted/20'
                  }`}
                >
                  <div className="flex items-start gap-4">
                    <div className={`p-3 rounded-xl ${notification.isRead ? 'opacity-80' : ''} ${getIconBg(notification.type, notification.priority)}`}>
                      {getIcon(notification.type)}
                    </div>
                    
                    <div className="flex-1">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <h3 className={`font-semibold ${notification.isRead ? 'text-muted-foreground' : 'text-foreground'}`}>
                              {t(notification.titleAr, notification.titleEn)}
                            </h3>
                            <Badge variant="outline" className={priorityColors[notification.priority || 'low'] ?? priorityColors.low}>
                              {getPriorityLabel(notification.priority || 'low')}
                            </Badge>
                            {notification.isRead ? (
                              <Badge variant="secondary" className="text-xs">{t("مقروء", "Read")}</Badge>
                            ) : (
                              <span className="w-2 h-2 rounded-full bg-primary"></span>
                            )}
                          </div>
                          <p className={notification.isRead ? 'text-muted-foreground/90' : 'text-muted-foreground'}>
                            {t(notification.messageAr, notification.messageEn)}
                          </p>
                          <p className="text-sm text-muted-foreground mt-2">{notification.date}</p>
                        </div>
                        
                        <div className="flex items-center gap-2">
                          {!notification.isRead && (
                            <Button 
                              variant="ghost" 
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                markAsRead(notification.id);
                              }}
                            >
                              <Check size={16} />
                            </Button>
                          )}
                          <Button 
                            variant="ghost" 
                            size="sm"
                            className="text-muted-foreground hover:text-destructive"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteNotification(notification.id);
                            }}
                          >
                            <X size={16} />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
