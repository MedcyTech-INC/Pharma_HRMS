import { useState, useCallback } from 'react';
import { Employee } from '../types';
import * as employeeService from '../lib/services/employee-service';

export function useEmployees() {
  const [employees, setEmployees] = useState<Employee[]>(() => {
    try {
      const cached = typeof window !== 'undefined' ? sessionStorage.getItem('pharma_hrms_cached_employees') : null;
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stripHeavyPayloads = (emps: Employee[]): Employee[] => {
    return emps.map(emp => ({
      ...emp,
      attendanceRecords: (emp.attendanceRecords || []).slice(-10).map(a => ({
        date: a.date,
        status: a.status,
        note: a.note
      })),
      checkInLogs: (emp.checkInLogs || []).slice(-10).map(c => ({
        ...c,
        photoUrl: undefined,
        checkOutPhotoUrl: undefined
      })),
      locationPins: (emp.locationPins || []).slice(-10).map(p => ({
        ...p,
        photoUrl: undefined
      })),
      payslips: (emp.payslips || []).slice(-3)
    }));
  };

  const saveLocalData = (emps: Employee[]) => {
    try {
      // Strip heavy photo payloads and historical archives before caching to prevent QuotaExceededError (5MB limit)
      localStorage.setItem('pharma_hrms_local_employees', JSON.stringify(stripHeavyPayloads(emps)));
    } catch (storageErr) {
      console.warn('Could not cache employees to localStorage:', storageErr);
      try {
        // If quota was already corrupted or exceeded by previous sessions, purge old cache safely
        localStorage.removeItem('pharma_hrms_local_employees');
        localStorage.removeItem('hrms_local_employees');
      } catch {
        // Ignore
      }
    }
  };

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);

      try {
        await employeeService.seedInitialDatabase();
      } catch (seedErr) {
        console.warn('Seed database checked/passed:', seedErr);
      }

      const emps = await employeeService.fetchAllEmployeesData();
      setEmployees(emps);
      try {
        if (typeof window !== 'undefined') {
          sessionStorage.setItem('pharma_hrms_cached_employees', JSON.stringify(stripHeavyPayloads(emps)));
        }
      } catch {
        try { sessionStorage.removeItem('pharma_hrms_cached_employees'); } catch { }
      }
    } catch (err: any) {
      console.error('Error fetching Supabase employee data:', err);
      const errDetails = err?.message || err?.details || 'Database connection offline.';
      setError(`Database connection notice: "${errDetails}". Ensure Supabase is configured and tables are migrated.`);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const addEmployee = async (emp: Omit<Employee, 'isCheckedIn' | 'leaveBalance' | 'leaveRequests' | 'attendanceRecords' | 'checkInLogs' | 'payslips'>) => {
    await employeeService.createEmployee(emp);
    await loadData();
  };

  const updateEmployee = async (id: string, fields: Partial<Employee>) => {
    await employeeService.updateEmployee(id, fields);
    await loadData();
  };

  const deleteEmployee = async (id: string) => {
    await employeeService.deleteEmployee(id);
    await loadData();
  };

  const toggleStatus = async (id: string, status: 'active' | 'inactive') => {
    await employeeService.toggleEmployeeStatus(id, status);
    await loadData();
  };

  const changePassword = async (id: string, newPassword: string) => {
    await employeeService.updateEmployeePassword(id, newPassword);
    setEmployees(prev => {
      return prev.map(e => e.id === id ? { ...e, password: newPassword } : e);
    });
    await loadData();
  };

  return {
    employees,
    isLoading,
    error,
    isLocalMode: false,
    loadData,
    addEmployee,
    updateEmployee,
    deleteEmployee,
    toggleStatus,
    changePassword
  };
}
