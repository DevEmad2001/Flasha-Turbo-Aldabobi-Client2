import { useState } from "react";
import { Plus, Search, Edit, Trash2, User, Users, DollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getEmployees, createEmployee, updateEmployee, deleteEmployee, type Employee, type CreateEmployeeInput } from "@/api/employees";
import { getRoles } from "@/api/roles";
import { useToast } from "@/hooks/use-toast";
import PageWrapper from "@/components/PageWrapper";

export default function Employees() {
  const { t } = useLanguage();
  const { user, hasPermission } = useAuth();
  const { toast } = useToast();
  const currency = t("د.أ", "JD");
  const queryClient = useQueryClient();
  
  const isAdmin = user?.role === 'admin';
  const canCreateEmployees = isAdmin || hasPermission('manage_employees') || hasPermission('create_employees');
  const canEditEmployees = isAdmin || hasPermission('manage_employees') || hasPermission('edit_employees');
  const canDeleteEmployees = isAdmin || hasPermission('manage_employees') || hasPermission('delete_employees');
  const canManageEmployees = canCreateEmployees || canEditEmployees || canDeleteEmployees;

  const { data: employees = [], isLoading } = useQuery({
    queryKey: ['employees'],
    queryFn: getEmployees,
  });

  const { data: roles = [] } = useQuery({
    queryKey: ['roles'],
    queryFn: getRoles,
  });

  const createMutation = useMutation({
    mutationFn: createEmployee,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      toast({ title: t("تمت العملية", "Success"), description: t("تم إضافة الموظف بنجاح", "Employee added successfully") });
      setIsAddDialogOpen(false);
      setNewEmployee({
        name: "",
        username: "",
        password: "",
        role: "" as any,
        salary: "",
        phone: "",
      });
    },
    onError: (error) => {
      console.error(error);
      toast({ title: t("خطأ", "Error"), description: error instanceof Error ? error.message : t("حدث خطأ أثناء إضافة الموظف", "Error adding employee"), variant: "destructive" });
    }
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Employee> }) => updateEmployee(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      toast({ title: t("تمت العملية", "Success"), description: t("تم تحديث الموظف بنجاح", "Employee updated successfully") });
      setIsEditDialogOpen(false);
      setEditingEmployee(null);
    },
    onError: (error) => {
      console.error(error);
      toast({ title: t("خطأ", "Error"), description: error instanceof Error ? error.message : t("حدث خطأ أثناء تحديث الموظف", "Error updating employee"), variant: "destructive" });
    }
  });

  const deleteMutation = useMutation({
    mutationFn: deleteEmployee,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] });
      toast({ title: t("تمت العملية", "Success"), description: t("تم حذف الموظف بنجاح", "Employee deleted successfully") });
    },
    onError: (error) => {
      console.error(error);
      toast({ title: t("خطأ", "Error"), description: error instanceof Error ? error.message : t("حدث خطأ أثناء حذف الموظف", "Error deleting employee"), variant: "destructive" });
    }
  });

  const [searchQuery, setSearchQuery] = useState("");
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<(Employee & { password?: string }) | null>(null);

  const [newEmployee, setNewEmployee] = useState({
    name: "",
    username: "",
    password: "",
    role: "",
    salary: "",
    phone: "",
  });

  const filteredEmployees = employees.filter(e => {
    const matchesSearch = e.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
      e.username.toLowerCase().includes(searchQuery.toLowerCase());
    
    if (canManageEmployees) return matchesSearch;
    return matchesSearch && e.username === user?.username;
  });

  const handleAddEmployee = () => {
    if (createMutation.isPending) return;
    const salaryNum = Number(newEmployee.salary);
    const employee: CreateEmployeeInput = {
      name: newEmployee.name.trim(),
      username: newEmployee.username.trim(),
      password: newEmployee.password,
      role: newEmployee.role,
      salary: Number.isFinite(salaryNum) ? salaryNum : 0,
      phone: (newEmployee.phone || "").trim(),
      startDate: new Date().toISOString().split('T')[0],
      status: "active",
    };
    createMutation.mutate(employee);
  };

  const handleUpdateEmployee = () => {
    if (!editingEmployee || updateMutation.isPending) return;
    
    updateMutation.mutate({
      id: editingEmployee.id,
      data: {
        name: editingEmployee.name,
        username: editingEmployee.username,
        password: editingEmployee.password,
        role: editingEmployee.role,
        salary: editingEmployee.salary,
        phone: editingEmployee.phone,
        status: editingEmployee.status
      } as any
    });
  };

  const openEditDialog = (employee: Employee) => {
    setEditingEmployee(employee);
    setIsEditDialogOpen(true);
  };

  const handleDeleteEmployee = (id: string) => {
    if (confirm(t("هل أنت متأكد من حذف هذا الموظف؟", "Are you sure you want to delete this employee?"))) {
      deleteMutation.mutate(id);
    }
  };

  const statusColors = {
    "active": "bg-success/10 text-success border-success/20",
    "inactive": "bg-muted text-muted-foreground border-muted",
  };

  return (
    <PageWrapper
      title={t("الموظفين", "Employees")}
      description={t("إدارة الموظفين والصلاحيات", "Manage employees and permissions")}
      icon={<Users size={28} />}
      actions={
        canManageEmployees ? (
          <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
            <DialogTrigger asChild>
              <Button className="gap-2">
                <Plus size={20} />
                {t("إضافة موظف", "Add Employee")}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>{t("إضافة موظف جديد", "Add New Employee")}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4 mt-4">
                <div>
                  <Label>{t("الاسم الكامل", "Full Name")}</Label>
                  <Input 
                    value={newEmployee.name}
                    onChange={(e) => setNewEmployee({...newEmployee, name: e.target.value})}
                    placeholder={t("أدخل اسم الموظف", "Enter employee name")}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>{t("اسم المستخدم", "Username")}</Label>
                    <Input 
                      value={newEmployee.username}
                      onChange={(e) => setNewEmployee({...newEmployee, username: e.target.value})}
                      placeholder="username"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <Label>{t("كلمة المرور", "Password")}</Label>
                    <Input 
                      type="password"
                      value={newEmployee.password}
                      onChange={(e) => setNewEmployee({...newEmployee, password: e.target.value})}
                      placeholder="••••••"
                      dir="ltr"
                    />
                  </div>
                </div>
                <div>
                  <Label>{t("الدور", "Role")}</Label>
                  <Select 
                    value={newEmployee.role}
                    onValueChange={(value) => setNewEmployee({...newEmployee, role: value})}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("اختر الدور", "Select Role")} />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((role) => (
                        <SelectItem key={role.id} value={role.name}>
                          <div className="flex items-center gap-2">
                            <User size={16} />
                            <span>{role.name}</span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>{t("الراتب", "Salary")} ({currency})</Label>
                    <Input 
                      type="number"
                      min={0}
                      value={newEmployee.salary}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === '' || v === '-') return setNewEmployee({...newEmployee, salary: v});
                        const n = parseFloat(v);
                        setNewEmployee({...newEmployee, salary: (!isNaN(n) && n < 0) ? '0' : v});
                      }}
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <Label>{t("رقم الهاتف", "Phone")}</Label>
                    <Input 
                      value={newEmployee.phone}
                      onChange={(e) => setNewEmployee({...newEmployee, phone: e.target.value})}
                      placeholder="07xxxxxxxx"
                      dir="ltr"
                    />
                  </div>
                </div>
                <Button 
                  onClick={handleAddEmployee} 
                  className="w-full"
                  disabled={!newEmployee.name || !newEmployee.username || !newEmployee.password || !newEmployee.role || createMutation.isPending}
                >
                  {createMutation.isPending ? t("جاري الإضافة...", "Adding...") : t("إضافة الموظف", "Add Employee")}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        ) : null
      }
    >
      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("تعديل بيانات الموظف", "Edit Employee Details")}</DialogTitle>
          </DialogHeader>
          {editingEmployee && (
            <div className="space-y-4 mt-4">
              <div>
                <Label>{t("الاسم الكامل", "Full Name")}</Label>
                <Input 
                  value={editingEmployee.name}
                  onChange={(e) => setEditingEmployee({...editingEmployee, name: e.target.value})}
                  placeholder={t("أدخل اسم الموظف", "Enter employee name")}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>{t("اسم المستخدم", "Username")}</Label>
                  <Input 
                    value={editingEmployee.username || ""}
                    onChange={(e) => setEditingEmployee({...editingEmployee, username: e.target.value})}
                    placeholder="username"
                    dir="ltr"
                  />
                </div>
                <div>
                  <Label>{t("كلمة المرور", "Password")}</Label>
                  <Input 
                    type="password"
                    value={editingEmployee.password || ""}
                    onChange={(e) => setEditingEmployee({...editingEmployee, password: e.target.value})}
                    placeholder={t("اتركه فارغاً للإبقاء", "Leave empty to keep")}
                    dir="ltr"
                  />
                </div>
              </div>
              <div>
                <Label>{t("الدور", "Role")}</Label>
                <Select 
                  value={editingEmployee.role}
                  onValueChange={(value) => setEditingEmployee({...editingEmployee, role: value as any})}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("اختر الدور", "Select Role")} />
                  </SelectTrigger>
                  <SelectContent>
                    {roles.map((role) => (
                      <SelectItem key={role.id} value={role.name}>
                        <div className="flex items-center gap-2">
                          <User size={16} />
                          <span>{role.name}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{t("الحالة", "Status")}</Label>
                <Select 
                  value={editingEmployee.status}
                  onValueChange={(value) => setEditingEmployee({...editingEmployee, status: value as any})}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("اختر الحالة", "Select Status")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">
                      <span className="text-success">{t("نشط", "Active")}</span>
                    </SelectItem>
                    <SelectItem value="inactive">
                      <span className="text-muted-foreground">{t("غير نشط", "Inactive")}</span>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>{t("الراتب", "Salary")} ({currency})</Label>
                  <Input 
                    type="number"
                    min={0}
                    value={editingEmployee.salary}
                    onChange={(e) => setEditingEmployee({...editingEmployee, salary: Math.max(0, parseFloat(e.target.value) || 0)})}
                    placeholder="0"
                  />
                </div>
                <div>
                  <Label>{t("رقم الهاتف", "Phone")}</Label>
                  <Input 
                    value={editingEmployee.phone}
                    onChange={(e) => setEditingEmployee({...editingEmployee, phone: e.target.value})}
                    placeholder="07xxxxxxxx"
                    dir="ltr"
                  />
                </div>
              </div>
              <Button 
                onClick={handleUpdateEmployee} 
                className="w-full"
                disabled={!editingEmployee.name || !editingEmployee.role || !editingEmployee.username || updateMutation.isPending}
              >
                {updateMutation.isPending ? t("جاري الحفظ...", "Saving...") : t("حفظ التغييرات", "Save Changes")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <div className="relative max-w-md mb-6">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={20} />
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t("البحث عن موظف...", "Search for an employee...")}
          className="pr-10"
        />
      </div>

      {canCreateEmployees && (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("إجمالي الموظفين", "Total Employees")}</p>
              <p className="text-2xl font-bold mt-1">{employees.length}</p>
            </div>
            <div className="p-3 rounded-xl bg-primary/10 text-primary">
              <User size={24} />
            </div>
          </div>
        </div>
        
        <div className="stat-card">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-muted-foreground">{t("إجمالي الرواتب", "Total Salaries")}</p>
              <p className="text-2xl font-bold mt-1">
                {employees.reduce((acc, e) => acc + e.salary, 0)} {currency}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-success/10 text-success">
              <DollarSign size={24} />
            </div>
          </div>
        </div>
      </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredEmployees.map((employee) => (
          <div key={employee.id} className="glass-card rounded-xl p-6">
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-xl gradient-primary flex items-center justify-center text-white text-xl font-bold">
                  {employee.name.charAt(0)}
                </div>
                <div>
                  <h3 className="font-semibold text-lg">{employee.name}</h3>
                  {canManageEmployees && (
                    <p className="text-sm text-muted-foreground">@{employee.username}</p>
                  )}
                </div>
              </div>
              {canManageEmployees && (
                <Badge variant="outline" className={statusColors[employee.status]}>
                  {t(employee.status === "active" ? "نشط" : "غير نشط", employee.status === "active" ? "Active" : "Inactive")}
                </Badge>
              )}
            </div>
            
            {canManageEmployees && (
              <div className="space-y-3 mb-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{t("الدور", "Role")}</span>
                  <span className="flex items-center gap-1 font-medium">
                    <User size={16} />
                    {employee.role}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{t("الراتب", "Salary")}</span>
                  <span className="font-semibold text-primary">{employee.salary} {currency}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{t("الهاتف", "Phone")}</span>
                  <span dir="ltr">{employee.phone}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{t("تاريخ البدء", "Start Date")}</span>
                  <span>{employee.startDate}</span>
                </div>
              </div>
            )}
            
            {(canEditEmployees || canDeleteEmployees) && (
              <div className="pt-4 border-t border-border">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm text-muted-foreground">{t("إجمالي المبيعات", "Total Sales")}</span>
                  <span className="text-xl font-bold text-success">{employee.totalSales || 0} {currency}</span>
                </div>
                
                <div className="flex items-center gap-2">
                  {canEditEmployees && (
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => openEditDialog(employee)}>
                    <Edit size={16} className="ml-1" />
                    {t("تعديل", "Edit")}
                  </Button>
                  )}
                  {canDeleteEmployees && (
                  <Button 
                    variant="outline" 
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => handleDeleteEmployee(employee.id)}
                  >
                    <Trash2 size={16} />
                  </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      {filteredEmployees.length === 0 && (
        <div className="text-center py-16">
          <User className="mx-auto text-muted-foreground mb-4" size={64} />
          <h3 className="text-xl font-semibold text-foreground">{t("لا يوجد موظفين", "No employees found")}</h3>
          <p className="text-muted-foreground mt-2">
            {t("لم يتم العثور على موظفين يطابقون البحث", "No employees match your search")}
          </p>
        </div>
      )}
    </PageWrapper>
  );
}
