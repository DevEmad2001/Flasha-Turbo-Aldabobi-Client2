import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Search } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useToast } from "@/hooks/use-toast";
import PageWrapper from "@/components/PageWrapper";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  getRoles,
  createRole,
  updateRole,
  deleteRole,
  Role,
} from "@/api/roles";

const PERMISSION_GROUPS = [
  {
    titleKey: "dashboard",
    title: "لوحة التحكم",
    permissions: [{ id: "view_dashboard", label: "عرض لوحة التحكم" }],
  },
  {
    titleKey: "products",
    title: "المنتجات والفئات",
    permissions: [
      { id: "view_products", label: "عرض المنتجات" },
      { id: "create_products", label: "إنشاء منتج" },
      { id: "edit_products", label: "تعديل منتج" },
      { id: "delete_products", label: "حذف منتج" },
      { id: "view_categories", label: "عرض الفئات" },
      { id: "create_categories", label: "إنشاء فئة" },
      { id: "edit_categories", label: "تعديل فئة" },
      { id: "delete_categories", label: "حذف فئة" },
    ],
  },
  {
    titleKey: "products_manage",
    title: "المنتجات والفئات (صلاحية شاملة)",
    permissions: [{ id: "manage_products", label: "إدارة كاملة - المنتجات والفئات" }],
  },
  {
    titleKey: "sales",
    title: "المبيعات والمرتجعات",
    permissions: [
      { id: "view_sales", label: "عرض المبيعات" },
      { id: "view_daily_sales_summary", label: "عرض ملخص مبيعات اليوم" },
      {
        id: "view_pos",
        label: "عرض البيع السريع (نقطة البيع)",
        labelEn: "View quick sale (POS)",
      },
      { id: "create_sales", label: "إنشاء مبيعة" },
      { id: "create_suspended_sales", label: "إنشاء فاتورة معلقة" },
      { id: "cancel_suspended_sales", label: "إلغاء فاتورة معلقة" },
      { id: "edit_sales", label: "تعديل مبيعة" },
      { id: "delete_sales", label: "حذف مبيعة" },
      { id: "view_returns", label: "عرض المرتجعات" },
      { id: "create_returns", label: "إنشاء إرجاع" },
      { id: "edit_returns", label: "تعديل/قبول/رفض إرجاع" },
      { id: "delete_returns", label: "حذف إرجاع" },
    ],
  },
  {
    titleKey: "sales_manage",
    title: "المبيعات والمرتجعات (صلاحية شاملة)",
    permissions: [
      { id: "manage_sales", label: "إدارة كاملة - المبيعات" },
      { id: "manage_returns", label: "إدارة كاملة - المرتجعات" },
    ],
  },
  {
    titleKey: "inventory",
    title: "المخزون والحركات",
    permissions: [
      { id: "view_transfers", label: "عرض التحويلات" },
      { id: "create_transfers", label: "إنشاء تحويل" },
      { id: "edit_transfers", label: "تعديل تحويل" },
      { id: "delete_transfers", label: "حذف تحويل" },
      { id: "view_withdrawals", label: "عرض السحوبات" },
      { id: "create_withdrawals", label: "إنشاء سحب" },
      { id: "edit_withdrawals", label: "تعديل سحب" },
      { id: "delete_withdrawals", label: "حذف سحب" },
      { id: "view_employee_warehouses", label: "عرض مستودعات الموظفين" },
      { id: "manage_employee_warehouses", label: "إدارة مستودعات الموظفين" },
      { id: "view_damage_warehouse", label: "عرض مستودع الإتلاف" },
      { id: "manage_damage_warehouse", label: "إتلاف أصناف / إدارة مستودع الإتلاف" },
      { id: "view_lost_items", label: "عرض العناصر المفقودة" },
      { id: "create_lost_items", label: "إضافة عنصر مفقود" },
      { id: "edit_lost_items", label: "تعديل عنصر مفقود" },
      { id: "delete_lost_items", label: "حذف عنصر مفقود" },
      { id: "manage_lost_items", label: "إدارة كاملة - المفقودات" },
      { id: "view_external_purchase", label: "عرض الشراء الخارجي" },
      { id: "create_external_purchase", label: "إنشاء شراء خارجي" },
      { id: "edit_external_purchase", label: "تعديل/تأكيد/رفض شراء خارجي" },
      { id: "delete_external_purchase", label: "حذف شراء خارجي" },
    ],
  },
  {
    titleKey: "inventory_manage",
    title: "المخزون (صلاحيات شاملة)",
    permissions: [
      { id: "manage_transfers", label: "إدارة كاملة - التحويلات" },
      { id: "manage_withdrawals", label: "إدارة كاملة - السحوبات" },
      { id: "manage_external_purchase", label: "إدارة كاملة - الشراء الخارجي" },
    ],
  },
  {
    titleKey: "employees",
    title: "الموظفين والمستخدمين",
    permissions: [
      { id: "view_employees", label: "عرض الموظفين" },
      { id: "create_employees", label: "إنشاء موظف" },
      { id: "edit_employees", label: "تعديل موظف" },
      { id: "delete_employees", label: "حذف موظف" },
      { id: "view_roles", label: "عرض الأدوار" },
      { id: "manage_roles", label: "إدارة الأدوار" },
    ],
  },
  {
    titleKey: "employees_manage",
    title: "الموظفين (صلاحية شاملة)",
    permissions: [{ id: "manage_employees", label: "إدارة كاملة - الموظفين" }],
  },
  {
    titleKey: "finance",
    title: "المالية والمحاسبة",
    permissions: [
      { id: "view_expenses", label: "عرض المصروفات" },
      { id: "create_expenses", label: "إنشاء مصروف" },
      { id: "edit_expenses", label: "تعديل مصروف" },
      { id: "delete_expenses", label: "حذف مصروف" },
      { id: "view_daily_cash", label: "عرض الكاش اليومي" },
      { id: "manage_daily_cash", label: "إدارة الكاش اليومي" },
      { id: "view_accounting", label: "عرض المحاسبة والجرد" },
      { id: "manage_accounting", label: "إدارة المحاسبة والجرد" },
    ],
  },
  {
    titleKey: "finance_manage",
    title: "المالية (صلاحيات شاملة)",
    permissions: [
      { id: "manage_expenses", label: "إدارة كاملة - المصروفات" },
    ],
  },
  {
    titleKey: "customers",
    title: "العملاء",
    permissions: [
      { id: "view_customers", label: "عرض العملاء" },
      { id: "create_customers", label: "إنشاء عميل" },
      { id: "edit_customers", label: "تعديل عميل" },
      { id: "delete_customers", label: "حذف عميل" },
    ],
  },
  {
    titleKey: "customers_manage",
    title: "العملاء (صلاحية شاملة)",
    permissions: [{ id: "manage_customers", label: "إدارة كاملة - العملاء" }],
  },
  {
    titleKey: "others",
    title: "أخرى",
    permissions: [
      { id: "view_customer_requests", label: "عرض طلبات العملاء" },
      { id: "create_customer_requests", label: "إنشاء طلب" },
      { id: "edit_customer_requests", label: "تعديل/توفير/رفض طلب" },
      { id: "edit_customer_request_prices", label: "تعديل أسعار طلب العميل" },
      { id: "approve_customer_requests", label: "موافقة طلبات العملاء (إدارة)" },
      { id: "delete_customer_requests", label: "حذف طلب" },
      { id: "view_notifications", label: "عرض الإشعارات" },
      { id: "view_reports", label: "عرض التقارير" },
      { id: "view_settings", label: "عرض الإعدادات" },
    ],
  },
  {
    titleKey: "others_manage",
    title: "أخرى (صلاحية شاملة)",
    permissions: [{ id: "manage_customer_requests", label: "إدارة كاملة - طلبات العملاء" }],
  },
];

type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

type PermissionGroupPermission = PermissionGroup["permissions"][number];

function permissionLabel(
  perm: PermissionGroupPermission,
  t: (ar: string, en: string) => string
): string {
  const ext = perm as PermissionGroupPermission & { labelEn?: string };
  return ext.labelEn ? t(ext.label, ext.labelEn) : perm.label;
}

interface RoleFormProps {
  roleName: string;
  selectedPermissions: string[];
  onRoleNameChange: (value: string) => void;
  onTogglePermission: (id: string) => void;
  onToggleGroup: (groupPermissions: PermissionGroupPermission[]) => void;
  defaultAccordionValues: string[];
  t: (ar: string, en: string) => string;
}

function RoleForm({
  roleName,
  selectedPermissions,
  onRoleNameChange,
  onTogglePermission,
  onToggleGroup,
  defaultAccordionValues,
  t,
}: RoleFormProps) {
  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor="role-name">
          {t("اسم الدور", "Role Name")}
        </Label>
        <Input
          id="role-name"
          name="roleName"
          autoComplete="off"
          value={roleName}
          onChange={(e) => onRoleNameChange(e.target.value)}
        />
      </div>

      <div className="mt-4 border rounded-md">
        <ScrollArea className="h-[380px] p-4">
          <Accordion
            type="multiple"
            defaultValue={defaultAccordionValues}
          >
            {PERMISSION_GROUPS.map((group) => {
              const allSelected = group.permissions.every((p) =>
                selectedPermissions.includes(p.id)
              );

              return (
                <AccordionItem
                  key={group.titleKey}
                  value={group.titleKey}
                >
                  <AccordionTrigger>
                    {group.title}
                  </AccordionTrigger>

                  <AccordionContent>
                    <div className="flex items-center gap-2 mb-3">
                      <Checkbox
                        id={`group-${group.titleKey}`}
                        checked={allSelected}
                        onCheckedChange={() =>
                          onToggleGroup(group.permissions)
                        }
                      />
                      <Label htmlFor={`group-${group.titleKey}`}>
                        {t("تحديد الكل", "Select all")}
                      </Label>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {group.permissions.map((perm) => (
                        <div
                          key={perm.id}
                          className="flex items-center gap-2"
                        >
                          <Checkbox
                            id={perm.id}
                            checked={selectedPermissions.includes(perm.id)}
                            onCheckedChange={() =>
                              onTogglePermission(perm.id)
                            }
                          />
                          <Label htmlFor={perm.id}>
                            {permissionLabel(perm, t)}
                          </Label>
                        </div>
                      ))}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        </ScrollArea>
      </div>
    </>
  );
}

export default function Roles() {
  const { user, hasPermission } = useAuth();
  const { t } = useLanguage();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const isAdmin = user?.role === "admin";
  const canManageRoles = isAdmin || hasPermission("manage_roles");

  const [searchTerm, setSearchTerm] = useState("");
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [selectedRole, setSelectedRole] = useState<Role | null>(null);
  const [roleName, setRoleName] = useState("");
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);

  const { data: roles = [], isLoading } = useQuery({
    queryKey: ["roles"],
    queryFn: getRoles,
  });

  const defaultAccordionValues = useMemo(
    () => PERMISSION_GROUPS.map((g) => g.titleKey),
    []
  );

  const filteredRoles = useMemo(
    () =>
      roles.filter((role) =>
        role.name.toLowerCase().includes(searchTerm.toLowerCase())
      ),
    [roles, searchTerm]
  );

  const resetForm = () => {
    setRoleName("");
    setSelectedPermissions([]);
    setSelectedRole(null);
  };

  const handleRoleNameChange = (value: string) => {
    setRoleName(value);
  };

  const togglePermission = (id: string) => {
    setSelectedPermissions((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]
    );
  };

  const toggleGroup = (groupPermissions: PermissionGroupPermission[]) => {
    const ids = groupPermissions.map((p) => p.id);
    const allSelected = ids.every((id) => selectedPermissions.includes(id));

    if (allSelected) {
      setSelectedPermissions((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedPermissions((prev) => [...new Set([...prev, ...ids])]);
    }
  };

  const createMutation = useMutation({
    mutationFn: createRole,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles"] });
      toast({
        title: t("تمت العملية", "Success"),
        description: t("تم إنشاء الدور بنجاح", "Role created successfully"),
      });
      setIsAddOpen(false);
      resetForm();
    },
    onError: (error: unknown) => {
      const anyError = error as any;
      const message =
        anyError?.response?.data?.error ||
        anyError?.response?.data?.message ||
        anyError?.message;

      if (typeof message === "string" && message.includes("UNIQUE")) {
        toast({
          variant: "destructive",
          title: t("خطأ", "Error"),
          description: t(
            "اسم الدور موجود مسبقاً",
            "Role name already exists"
          ),
        });
      } else {
        toast({
          variant: "destructive",
          title: t("خطأ", "Error"),
          description: message || "Server Error",
        });
      }
    },
  });

  const updateMutation = useMutation({
    mutationFn: (data: { id: string; role: Partial<Role> }) =>
      updateRole(data.id, data.role),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles"] });
      toast({
        title: t("تم التحديث", "Success"),
        description: t("تم تعديل الدور بنجاح", "Role updated successfully"),
      });
      setIsEditOpen(false);
      resetForm();
    },
    onError: (error: unknown) => {
      const anyError = error as any;
      const message =
        anyError?.response?.data?.error ||
        anyError?.response?.data?.message ||
        anyError?.message;

      toast({
        variant: "destructive",
        title: t("خطأ", "Error"),
        description: message || "Server Error",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteRole,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["roles"] });
      toast({
        title: t("تم الحذف", "Success"),
        description: t("تم حذف الدور بنجاح", "Role deleted successfully"),
      });
    },
    onError: (error: unknown) => {
      const anyError = error as any;
      const message =
        anyError?.response?.data?.error ||
        anyError?.response?.data?.message ||
        anyError?.message;

      toast({
        variant: "destructive",
        title: t("خطأ", "Error"),
        description: message || "Server Error",
      });
    },
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const name = roleName.trim();
    if (!name) {
      toast({
        variant: "destructive",
        title: t("خطأ", "Error"),
        description: t(
          "يرجى إدخال اسم الدور قبل الحفظ",
          "Please enter role name before saving"
        ),
      });
      return;
    }
    createMutation.mutate({ name, permissions: selectedPermissions });
  };

  const handleUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    const name = roleName.trim();
    if (!selectedRole || !name) {
      return;
    }
    updateMutation.mutate({
      id: selectedRole.id,
      role: { name, permissions: selectedPermissions },
    });
  };

  const openEdit = (role: Role) => {
    setSelectedRole(role);
    setRoleName(role.name);
    setSelectedPermissions(role.permissions || []);
    setIsEditOpen(true);
  };

  if (!canManageRoles) {
    return (
      <PageWrapper title={t("إدارة الأدوار", "Roles Management")}>
        <div className="p-8 text-center">
          {t("ليس لديك صلاحية", "No permission")}
        </div>
      </PageWrapper>
    );
  }

  return (
    <PageWrapper title={t("إدارة الأدوار", "Roles Management")}>
      <div className="flex justify-between items-center mb-6 gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500 h-4 w-4" />
          <Input
            placeholder={t("البحث عن دور...", "Search roles...")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10"
          />
        </div>

        <Dialog
          open={isAddOpen}
          onOpenChange={(open) => {
            setIsAddOpen(open);
            if (!open) {
              resetForm();
            } else {
              // عند فتح النافذة يتم تجهيز الفورم فقط
              setRoleName("");
              setSelectedPermissions([]);
              setSelectedRole(null);
            }
          }}
        >
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 h-4 w-4" />
              {t("إضافة دور", "Add Role")}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {t("إضافة دور جديد", "Add New Role")}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {t(
                  "قم بإدخال اسم الدور وتحديد الصلاحيات المناسبة له",
                  "Enter role name and assign permissions"
                )}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleCreate} className="space-y-4">
              <RoleForm
                roleName={roleName}
                selectedPermissions={selectedPermissions}
                onRoleNameChange={handleRoleNameChange}
                onTogglePermission={togglePermission}
                onToggleGroup={toggleGroup}
                defaultAccordionValues={defaultAccordionValues}
                t={t}
              />
              <DialogFooter>
                <Button
                  type="submit"
                  disabled={createMutation.isPending}
                >
                  {createMutation.isPending
                    ? t("جاري الإنشاء...", "Creating...")
                    : t("إنشاء", "Create")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="border rounded-lg">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("اسم الدور", "Role Name")}</TableHead>
              <TableHead>{t("عدد الصلاحيات", "Permissions Count")}</TableHead>
              <TableHead className="w-[120px]">
                {t("الإجراءات", "Actions")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell
                  colSpan={3}
                  className="text-center py-8"
                >
                  {t("جاري التحميل...", "Loading...")}
                </TableCell>
              </TableRow>
            ) : filteredRoles.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={3}
                  className="text-center py-8"
                >
                  {t("لا توجد أدوار مسجلة", "No roles found")}
                </TableCell>
              </TableRow>
            ) : (
              filteredRoles.map((role) => (
                <TableRow key={role.id}>
                  <TableCell className="font-medium">
                    {role.name}
                  </TableCell>
                  <TableCell>
                    {role.permissions?.length || 0}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => openEdit(role)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:text-destructive"
                        disabled={role.name === "admin"}
                        onClick={() => deleteMutation.mutate(role.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={isEditOpen}
        onOpenChange={(open) => {
          setIsEditOpen(open);
          if (!open) resetForm();
        }}
      >
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t("تعديل الدور", "Edit Role")}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {t(
                "قم بتعديل اسم الدور أو صلاحياته",
                "Edit role name or permissions"
              )}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleUpdate} className="space-y-4">
            <RoleForm
              roleName={roleName}
              selectedPermissions={selectedPermissions}
              onRoleNameChange={handleRoleNameChange}
              onTogglePermission={togglePermission}
              onToggleGroup={toggleGroup}
              defaultAccordionValues={defaultAccordionValues}
              t={t}
            />
            <DialogFooter>
              <Button
                type="submit"
                disabled={updateMutation.isPending}
              >
                {updateMutation.isPending
                  ? t("جاري التحديث...", "Updating...")
                  : t("تحديث", "Update")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageWrapper>
  );
}
