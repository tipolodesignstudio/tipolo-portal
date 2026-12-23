export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      activities: {
        Row: {
          id: string
          kind: string
          body: string
          occurred_at: string
          client_id: string | null
          contact_id: string | null
          deal_id: string | null
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          kind?: string
          body?: string
          occurred_at?: string
          client_id?: string | null
          contact_id?: string | null
          deal_id?: string | null
          created_by?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          kind?: string
          body?: string
          occurred_at?: string
          client_id?: string | null
          contact_id?: string | null
          deal_id?: string | null
          created_by?: string | null
          created_at?: string
        }
        Relationships: []
      }
      deals: {
        Row: {
          id: string
          title: string
          client_id: string | null
          contact_id: string | null
          stage: string
          value: number | null
          expected_close: string | null
          proposal_id: string | null
          notes: string | null
          closed_at: string | null
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          title: string
          client_id?: string | null
          contact_id?: string | null
          stage?: string
          value?: number | null
          expected_close?: string | null
          proposal_id?: string | null
          notes?: string | null
          closed_at?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          title?: string
          client_id?: string | null
          contact_id?: string | null
          stage?: string
          value?: number | null
          expected_close?: string | null
          proposal_id?: string | null
          notes?: string | null
          closed_at?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          id: string
          title: string
          due_date: string | null
          done: boolean
          done_at: string | null
          client_id: string | null
          contact_id: string | null
          deal_id: string | null
          project_id: string | null
          assigned_to: string | null
          notes: string | null
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          title: string
          due_date?: string | null
          done?: boolean
          done_at?: string | null
          client_id?: string | null
          contact_id?: string | null
          deal_id?: string | null
          project_id?: string | null
          assigned_to?: string | null
          notes?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          title?: string
          due_date?: string | null
          done?: boolean
          done_at?: string | null
          client_id?: string | null
          contact_id?: string | null
          deal_id?: string | null
          project_id?: string | null
          assigned_to?: string | null
          notes?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          mileage_category_id: string | null
          mileage_rate: number | null
          business_start: string | null
          geoapify_key: string | null
          address: string | null
          books_changed_at: string
          business_name: string | null
          currency: string
          drive_folder_id: string | null
          drive_projects_folder_id: string | null
          drive_proposals_folder_id: string | null
          drive_receipts_folder_id: string | null
          drive_tracker_file_id: string | null
          email: string | null
          expense_payment_methods: Json
          gst_number: string | null
          hours_per_day: number
          id: number
          income_payment_methods: Json
          job_seq_next: number
          job_seq_start: number
          job_seq_year: number
          logo_url: string | null
          payment_terms: string | null
          phone: string | null
          proposal_terms: string | null
          pst_number: string | null
          signature_url: string | null
          tax_lines: Json
          tracker_synced_at: string | null
          updated_at: string
        }
        Insert: {
          mileage_category_id?: string | null
          mileage_rate?: number | null
          business_start?: string | null
          geoapify_key?: string | null
          address?: string | null
          books_changed_at?: string
          business_name?: string | null
          currency?: string
          drive_folder_id?: string | null
          drive_projects_folder_id?: string | null
          drive_proposals_folder_id?: string | null
          drive_receipts_folder_id?: string | null
          drive_tracker_file_id?: string | null
          email?: string | null
          expense_payment_methods?: Json
          gst_number?: string | null
          hours_per_day?: number
          id?: number
          income_payment_methods?: Json
          job_seq_next?: number
          job_seq_start?: number
          job_seq_year?: number
          logo_url?: string | null
          payment_terms?: string | null
          phone?: string | null
          proposal_terms?: string | null
          pst_number?: string | null
          signature_url?: string | null
          tax_lines?: Json
          tracker_synced_at?: string | null
          updated_at?: string
        }
        Update: {
          mileage_category_id?: string | null
          mileage_rate?: number | null
          business_start?: string | null
          geoapify_key?: string | null
          address?: string | null
          books_changed_at?: string
          business_name?: string | null
          currency?: string
          drive_folder_id?: string | null
          drive_projects_folder_id?: string | null
          drive_proposals_folder_id?: string | null
          drive_receipts_folder_id?: string | null
          drive_tracker_file_id?: string | null
          email?: string | null
          expense_payment_methods?: Json
          gst_number?: string | null
          hours_per_day?: number
          id?: number
          income_payment_methods?: Json
          job_seq_next?: number
          job_seq_start?: number
          job_seq_year?: number
          logo_url?: string | null
          payment_terms?: string | null
          phone?: string | null
          proposal_terms?: string | null
          pst_number?: string | null
          signature_url?: string | null
          tax_lines?: Json
          tracker_synced_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      client_categories: {
        Row: {
          code: string | null
          created_at: string
          id: string
          name: string
          sort_order: number
        }
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          name: string
          sort_order?: number
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      client_contacts: {
        Row: {
          linkedin: string | null
          prefer: string | null
          source: string | null
          about: string | null
          last_contacted: string | null
          client_id: string
          created_at: string
          email: string | null
          id: string
          is_primary: boolean
          name: string
          phone: string | null
          title: string | null
          updated_at: string
        }
        Insert: {
          linkedin?: string | null
          prefer?: string | null
          source?: string | null
          about?: string | null
          last_contacted?: string | null
          client_id: string
          created_at?: string
          email?: string | null
          id?: string
          is_primary?: boolean
          name: string
          phone?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          linkedin?: string | null
          prefer?: string | null
          source?: string | null
          about?: string | null
          last_contacted?: string | null
          client_id?: string
          created_at?: string
          email?: string | null
          id?: string
          is_primary?: boolean
          name?: string
          phone?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_contacts_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      client_notes: {
        Row: {
          body: string
          client_id: string
          created_at: string
          created_by: string | null
          id: string
        }
        Insert: {
          body: string
          client_id: string
          created_at?: string
          created_by?: string | null
          id?: string
        }
        Update: {
          body?: string
          client_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_notes_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          client_status: string
          website: string | null
          founded: string | null
          about: string | null
          last_contacted: string | null
          category_id: string | null
          city: string | null
          created_at: string
          created_by: string | null
          default_rate: number | null
          email: string | null
          id: string
          is_individual: boolean
          is_internal: boolean
          latest_note: string | null
          latest_note_at: string | null
          name: string
          phone: string | null
          postal_code: string | null
          province: string | null
          status: string
          street: string | null
          tags: string[]
          updated_at: string
        }
        Insert: {
          client_status?: string
          website?: string | null
          founded?: string | null
          about?: string | null
          last_contacted?: string | null
          category_id?: string | null
          city?: string | null
          created_at?: string
          created_by?: string | null
          default_rate?: number | null
          email?: string | null
          id?: string
          is_individual?: boolean
          is_internal?: boolean
          latest_note?: string | null
          latest_note_at?: string | null
          name: string
          phone?: string | null
          postal_code?: string | null
          province?: string | null
          status?: string
          street?: string | null
          tags?: string[]
          updated_at?: string
        }
        Update: {
          client_status?: string
          website?: string | null
          founded?: string | null
          about?: string | null
          last_contacted?: string | null
          category_id?: string | null
          city?: string | null
          created_at?: string
          created_by?: string | null
          default_rate?: number | null
          email?: string | null
          id?: string
          is_individual?: boolean
          is_internal?: boolean
          latest_note?: string | null
          latest_note_at?: string | null
          name?: string
          phone?: string | null
          postal_code?: string | null
          province?: string | null
          status?: string
          street?: string | null
          tags?: string[]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "clients_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "client_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      cca_claims: {
        Row: {
          year: number
          cca_class: string
          claimed: number
        }
        Insert: {
          year: number
          cca_class: string
          claimed: number
        }
        Update: {
          year?: number
          cca_class?: string
          claimed?: number
        }
        Relationships: []
      }
      cca_items: {
        Row: {
          id: string
          expense_id: string | null
          name: string | null
          acquired_date: string | null
          cost: number | null
          cca_class: string
          business_pct: number
          in_use_date: string | null
          owned_before: boolean
          sold_date: string | null
          proceeds: number | null
          notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          expense_id?: string | null
          name?: string | null
          acquired_date?: string | null
          cost?: number | null
          cca_class?: string
          business_pct?: number
          in_use_date?: string | null
          owned_before?: boolean
          sold_date?: string | null
          proceeds?: number | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          expense_id?: string | null
          name?: string | null
          acquired_date?: string | null
          cost?: number | null
          cca_class?: string
          business_pct?: number
          in_use_date?: string | null
          owned_before?: boolean
          sold_date?: string | null
          proceeds?: number | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      employee_timesheets: {
        Row: {
          id: string
          employee_id: string
          work_date: string
          hours: number
          tasks: string
          status: string
          review_note: string | null
          reviewed_by: string | null
          reviewed_at: string | null
          pay_item_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          employee_id: string
          work_date: string
          hours: number
          tasks: string
          status?: string
          review_note?: string | null
          reviewed_by?: string | null
          reviewed_at?: string | null
          pay_item_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          employee_id?: string
          work_date?: string
          hours?: number
          tasks?: string
          status?: string
          review_note?: string | null
          reviewed_by?: string | null
          reviewed_at?: string | null
          pay_item_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_timesheets_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_timesheets_pay_item_id_fkey"
            columns: ["pay_item_id"]
            isOneToOne: false
            referencedRelation: "pay_items"
            referencedColumns: ["id"]
          },
        ]
      }
      employees: {
        Row: {
          id: string
          user_id: string | null
          full_name: string
          job_title: string | null
          address: string | null
          start_date: string
          end_date: string | null
          hourly_rate: number
          vacation_pct: number
          td1_federal: number | null
          td1_bc: number | null
          extra_tax: number
          ei_insurable: boolean
          notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          user_id?: string | null
          full_name: string
          job_title?: string | null
          address?: string | null
          start_date: string
          end_date?: string | null
          hourly_rate: number
          vacation_pct?: number
          td1_federal?: number | null
          td1_bc?: number | null
          extra_tax?: number
          ei_insurable?: boolean
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          user_id?: string | null
          full_name?: string
          job_title?: string | null
          address?: string | null
          start_date?: string
          end_date?: string | null
          hourly_rate?: number
          vacation_pct?: number
          td1_federal?: number | null
          td1_bc?: number | null
          extra_tax?: number
          ei_insurable?: boolean
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      pay_items: {
        Row: {
          id: string
          run_id: string
          employee_id: string
          hours: number
          rate: number
          regular: number
          vacation: number
          gross: number
          federal_tax: number
          bc_tax: number
          cpp: number
          cpp2: number
          ei: number
          net: number
          cpp_employer: number
          cpp2_employer: number
          ei_employer: number
          pensionable: number
          insurable: number
          ei_insurable: boolean
          other: number
          other_note: string | null
          extra_tax: number
        }
        Insert: {
          id?: string
          run_id: string
          employee_id: string
          hours: number
          rate: number
          regular: number
          vacation: number
          gross: number
          federal_tax: number
          bc_tax: number
          cpp: number
          cpp2: number
          ei: number
          net: number
          cpp_employer: number
          cpp2_employer: number
          ei_employer: number
          pensionable: number
          insurable: number
          ei_insurable: boolean
          other?: number
          other_note?: string | null
          extra_tax?: number
        }
        Update: {
          id?: string
          run_id?: string
          employee_id?: string
          hours?: number
          rate?: number
          regular?: number
          vacation?: number
          gross?: number
          federal_tax?: number
          bc_tax?: number
          cpp?: number
          cpp2?: number
          ei?: number
          net?: number
          cpp_employer?: number
          cpp2_employer?: number
          ei_employer?: number
          pensionable?: number
          insurable?: number
          ei_insurable?: boolean
          other?: number
          other_note?: string | null
          extra_tax?: number
        }
        Relationships: [
          {
            foreignKeyName: "pay_items_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pay_items_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "pay_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      pay_runs: {
        Row: {
          id: string
          period_start: string
          period_end: string
          pay_date: string
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          period_start: string
          period_end: string
          pay_date: string
          created_by?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          period_start?: string
          period_end?: string
          pay_date?: string
          created_by?: string | null
          created_at?: string
        }
        Relationships: []
      }
      payroll_admins: {
        Row: {
          user_id: string
        }
        Insert: {
          user_id: string
        }
        Update: {
          user_id?: string
        }
        Relationships: []
      }
      payroll_rates: {
        Row: {
          effective_from: string
          rates: Json
          source: string | null
          updated_at: string
        }
        Insert: {
          effective_from: string
          rates: Json
          source?: string | null
          updated_at?: string
        }
        Update: {
          effective_from?: string
          rates?: Json
          source?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      payroll_remittances: {
        Row: {
          month: string
          amount: number
          paid_date: string
          confirmation: string | null
          created_at: string
        }
        Insert: {
          month: string
          amount: number
          paid_date: string
          confirmation?: string | null
          created_at?: string
        }
        Update: {
          month?: string
          amount?: number
          paid_date?: string
          confirmation?: string | null
          created_at?: string
        }
        Relationships: []
      }
      expense_categories: {
        Row: {
          vehicle: boolean
          capital: boolean
          code_locked: boolean
          code: string | null
          description: string | null
          created_at: string
          id: string
          name: string
          sort_order: number
        }
        Insert: {
          vehicle?: boolean
          capital?: boolean
          code_locked?: boolean
          code?: string | null
          description?: string | null
          created_at?: string
          id?: string
          name: string
          sort_order?: number
        }
        Update: {
          vehicle?: boolean
          capital?: boolean
          code_locked?: boolean
          code?: string | null
          description?: string | null
          created_at?: string
          id?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      expenses: {
        Row: {
          trip_from: string | null
          trip_to: string | null
          round_trip: boolean
          km: number | null
          km_rate: number | null
          gst: number
          pst: number
          hst: number
          amount: number
          billable: boolean
          category_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          expense_date: string
          id: string
          invoice_id: string | null
          markup_pct: number
          notes: string | null
          payment_method: string | null
          project_id: string | null
          receipt_drive_id: string | null
          receipt_drive_url: string | null
          receipt_name: string | null
          receipt_url: string | null
          shared_cost_id: string | null
          tax_amount: number
          updated_at: string
          vendor: string | null
        }
        Insert: {
          trip_from?: string | null
          trip_to?: string | null
          round_trip?: boolean
          km?: number | null
          km_rate?: number | null
          gst?: number
          pst?: number
          hst?: number
          amount?: number
          billable?: boolean
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          expense_date?: string
          id?: string
          invoice_id?: string | null
          markup_pct?: number
          notes?: string | null
          payment_method?: string | null
          project_id?: string | null
          receipt_drive_id?: string | null
          receipt_drive_url?: string | null
          receipt_name?: string | null
          receipt_url?: string | null
          shared_cost_id?: string | null
          tax_amount?: number
          updated_at?: string
          vendor?: string | null
        }
        Update: {
          trip_from?: string | null
          trip_to?: string | null
          round_trip?: boolean
          km?: number | null
          km_rate?: number | null
          gst?: number
          pst?: number
          hst?: number
          amount?: number
          billable?: boolean
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          expense_date?: string
          id?: string
          invoice_id?: string | null
          markup_pct?: number
          notes?: string | null
          payment_method?: string | null
          project_id?: string | null
          receipt_drive_id?: string | null
          receipt_drive_url?: string | null
          receipt_name?: string | null
          receipt_url?: string | null
          shared_cost_id?: string | null
          tax_amount?: number
          updated_at?: string
          vendor?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_shared_cost_id_fkey"
            columns: ["shared_cost_id"]
            isOneToOne: false
            referencedRelation: "shared_costs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_cost_km: {
        Row: {
          year: number
          business_km: number | null
          total_km: number | null
        }
        Insert: {
          year: number
          business_km?: number | null
          total_km?: number | null
        }
        Update: {
          year?: number
          business_km?: number | null
          total_km?: number | null
        }
        Relationships: []
      }
      shared_costs: {
        Row: {
          id: string
          charged_date: string | null
          payee: string
          cost: string
          due: string | null
          base_amount: number
          fee: number
          source: string | null
          confirmed: boolean
          share_rule: string
          share_pct: number | null
          notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          charged_date?: string | null
          payee: string
          cost: string
          due?: string | null
          base_amount: number
          fee?: number
          source?: string | null
          confirmed?: boolean
          share_rule: string
          share_pct?: number | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          charged_date?: string | null
          payee?: string
          cost?: string
          due?: string | null
          base_amount?: number
          fee?: number
          source?: string | null
          confirmed?: boolean
          share_rule?: string
          share_pct?: number | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      fixed_costs: {
        Row: {
          annual_cost: number
          category_id: string | null
          created_at: string
          id: string
          item: string
          notes: string | null
          sort_order: number
          updated_at: string
        }
        Insert: {
          annual_cost?: number
          category_id?: string | null
          created_at?: string
          id?: string
          item?: string
          notes?: string | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          annual_cost?: number
          category_id?: string | null
          created_at?: string
          id?: string
          item?: string
          notes?: string | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fixed_costs_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      income: {
        Row: {
          gst: number
          pst: number
          hst: number
          amount: number
          client_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          income_date: string
          invoice_id: string | null
          payment_method: string | null
          project_id: string | null
          updated_at: string
        }
        Insert: {
          gst?: number
          pst?: number
          hst?: number
          amount?: number
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          income_date?: string
          invoice_id?: string | null
          payment_method?: string | null
          project_id?: string | null
          updated_at?: string
        }
        Update: {
          gst?: number
          pst?: number
          hst?: number
          amount?: number
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          income_date?: string
          invoice_id?: string | null
          payment_method?: string | null
          project_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "income_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "income_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: true
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "income_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      gmail_check: {
        Row: {
          checked_at: string | null
          created_at: string
          key_hash: string
          only_row: boolean
        }
        Insert: {
          checked_at?: string | null
          created_at?: string
          key_hash: string
          only_row?: boolean
        }
        Update: {
          checked_at?: string | null
          created_at?: string
          key_hash?: string
          only_row?: boolean
        }
        Relationships: []
      }
      invoice_emails: {
        Row: {
          created_at: string
          files: string[]
          message_id: string
          numbers: string[]
          reason: string | null
          recipients: string[]
          sent_at: string
          state: string
          subject: string
        }
        Insert: {
          created_at?: string
          files?: string[]
          message_id: string
          numbers?: string[]
          reason?: string | null
          recipients?: string[]
          sent_at: string
          state: string
          subject?: string
        }
        Update: {
          created_at?: string
          files?: string[]
          message_id?: string
          numbers?: string[]
          reason?: string | null
          recipients?: string[]
          sent_at?: string
          state?: string
          subject?: string
        }
        Relationships: []
      }
      invoices: {
        Row: {
          apply_taxes: boolean
          created_at: string
          created_by: string | null
          doc_mode: string
          due_date: string | null
          id: string
          issue_date: string
          line_items: Json
          notes: string | null
          number: string | null
          paid_date: string | null
          payment_method: string | null
          prepared_by: string | null
          progress_lines: Json
          project_id: string
          sections: Json
          sent_date: string | null
          sent_email_id: string | null
          source_drive_id: string | null
          source_drive_url: string | null
          source_name: string | null
          status: string
          subtotal: number
          tax_lines: Json
          tax_total: number
          total: number
          updated_at: string
        }
        Insert: {
          apply_taxes?: boolean
          created_at?: string
          created_by?: string | null
          doc_mode?: string
          due_date?: string | null
          id?: string
          issue_date?: string
          line_items?: Json
          notes?: string | null
          number?: string | null
          paid_date?: string | null
          payment_method?: string | null
          prepared_by?: string | null
          progress_lines?: Json
          project_id: string
          sections?: Json
          sent_date?: string | null
          sent_email_id?: string | null
          source_drive_id?: string | null
          source_drive_url?: string | null
          source_name?: string | null
          status?: string
          subtotal?: number
          tax_lines?: Json
          tax_total?: number
          total?: number
          updated_at?: string
        }
        Update: {
          apply_taxes?: boolean
          created_at?: string
          created_by?: string | null
          doc_mode?: string
          due_date?: string | null
          id?: string
          issue_date?: string
          line_items?: Json
          notes?: string | null
          number?: string | null
          paid_date?: string | null
          payment_method?: string | null
          prepared_by?: string | null
          progress_lines?: Json
          project_id?: string
          sections?: Json
          sent_date?: string | null
          sent_email_id?: string | null
          source_drive_id?: string | null
          source_drive_url?: string | null
          source_name?: string | null
          status?: string
          subtotal?: number
          tax_lines?: Json
          tax_total?: number
          total?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      keepalive: {
        Row: {
          id: number
          last_seen: string
        }
        Insert: {
          id: number
          last_seen?: string
        }
        Update: {
          id?: number
          last_seen?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          color: string | null
          cost_rate: number | null
          created_at: string
          email: string
          full_name: string | null
          id: string
          role: string
          updated_at: string
        }
        Insert: {
          color?: string | null
          cost_rate?: number | null
          created_at?: string
          email: string
          full_name?: string | null
          id: string
          role?: string
          updated_at?: string
        }
        Update: {
          color?: string | null
          cost_rate?: number | null
          created_at?: string
          email?: string
          full_name?: string | null
          id?: string
          role?: string
          updated_at?: string
        }
        Relationships: []
      }
      driving_weeks: {
        Row: {
          week_start: string
          created_by: string | null
          created_at: string
        }
        Insert: {
          week_start: string
          created_by?: string | null
          created_at?: string
        }
        Update: {
          week_start?: string
          created_by?: string | null
          created_at?: string
        }
        Relationships: []
      }
      vehicle_readings: {
        Row: {
          read_on: string
          km: number
          note: string | null
          created_at: string
        }
        Insert: {
          read_on: string
          km: number
          note?: string | null
          created_at?: string
        }
        Update: {
          read_on?: string
          km?: number
          note?: string | null
          created_at?: string
        }
        Relationships: []
      }
      odometer_readings: {
        Row: {
          year: number
          start_km: number | null
          end_km: number | null
          updated_at: string
        }
        Insert: {
          year: number
          start_km?: number | null
          end_km?: number | null
          updated_at?: string
        }
        Update: {
          year?: number
          start_km?: number | null
          end_km?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      project_types: {
        Row: {
          key: string
          name: string
          letter: string
          color: string
          position: number
          archived: boolean
          created_at: string
        }
        Insert: {
          key: string
          name: string
          letter: string
          color?: string
          position?: number
          archived?: boolean
          created_at?: string
        }
        Update: {
          key?: string
          name?: string
          letter?: string
          color?: string
          position?: number
          archived?: boolean
          created_at?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          billable: boolean
          budget: number | null
          client_id: string
          contact_id: string | null
          created_at: string
          created_by: string | null
          deliverables: Json
          description: string | null
          due_date: string | null
          hourly_rate: number | null
          id: string
          next_invoice_seq: number
          number: string | null
          scope: string
          source_pdf_path: string | null
          start_date: string | null
          status: string
          title: string
          updated_at: string
          closed_at: string | null
        }
        Insert: {
          billable?: boolean
          budget?: number | null
          client_id: string
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          deliverables?: Json
          description?: string | null
          due_date?: string | null
          hourly_rate?: number | null
          id?: string
          next_invoice_seq?: number
          number?: string | null
          scope?: string
          source_pdf_path?: string | null
          start_date?: string | null
          status?: string
          title: string
          updated_at?: string
          closed_at?: string | null
        }
        Update: {
          billable?: boolean
          budget?: number | null
          client_id?: string
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          deliverables?: Json
          description?: string | null
          due_date?: string | null
          hourly_rate?: number | null
          id?: string
          next_invoice_seq?: number
          number?: string | null
          scope?: string
          source_pdf_path?: string | null
          start_date?: string | null
          status?: string
          title?: string
          updated_at?: string
          closed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "projects_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "client_contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      proposal_revisions: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          note: string | null
          proposal_id: string
          revised_on: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          proposal_id: string
          revised_on?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          proposal_id?: string
          revised_on?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "proposal_revisions_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "proposals"
            referencedColumns: ["id"]
          },
        ]
      }
      proposal_templates: {
        Row: {
          created_at: string
          created_by: string | null
          default_line_items: Json
          id: string
          name: string
          sections: Json
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          default_line_items?: Json
          id?: string
          name: string
          sections?: Json
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          default_line_items?: Json
          id?: string
          name?: string
          sections?: Json
          updated_at?: string
        }
        Relationships: []
      }
      proposal_versions: {
        Row: {
          id: string
          proposal_id: string
          version: number
          snapshot: Json
          sent_on: string | null
          note: string | null
          created_by: string | null
          created_at: string
        }
        Insert: {
          id?: string
          proposal_id: string
          version: number
          snapshot: Json
          sent_on?: string | null
          note?: string | null
          created_by?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          proposal_id?: string
          version?: number
          snapshot?: Json
          sent_on?: string | null
          note?: string | null
          created_by?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "proposal_versions_proposal_id_fkey"
            columns: ["proposal_id"]
            isOneToOne: false
            referencedRelation: "proposals"
            referencedColumns: ["id"]
          },
        ]
      }
      proposals: {
        Row: {
          version: number
          deadline: string | null
          client_id: string
          converted_project_id: string | null
          created_at: string
          created_by: string | null
          decided_date: string | null
          doc_mode: string
          id: string
          line_items: Json
          number: string | null
          project_scope: string
          sections: Json
          sent_date: string | null
          source_pdf_path: string | null
          status: string
          subtotal: number
          template_id: string | null
          title: string
          updated_at: string
          valid_until: string | null
        }
        Insert: {
          version?: number
          deadline?: string | null
          client_id: string
          converted_project_id?: string | null
          created_at?: string
          created_by?: string | null
          decided_date?: string | null
          doc_mode?: string
          id?: string
          line_items?: Json
          number?: string | null
          project_scope?: string
          sections?: Json
          sent_date?: string | null
          source_pdf_path?: string | null
          status?: string
          subtotal?: number
          template_id?: string | null
          title: string
          updated_at?: string
          valid_until?: string | null
        }
        Update: {
          version?: number
          deadline?: string | null
          client_id?: string
          converted_project_id?: string | null
          created_at?: string
          created_by?: string | null
          decided_date?: string | null
          doc_mode?: string
          id?: string
          line_items?: Json
          number?: string | null
          project_scope?: string
          sections?: Json
          sent_date?: string | null
          source_pdf_path?: string | null
          status?: string
          subtotal?: number
          template_id?: string | null
          title?: string
          updated_at?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "proposals_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_converted_project_id_fkey"
            columns: ["converted_project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposals_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "proposal_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_tiers: {
        Row: {
          created_at: string
          hourly_rate: number | null
          id: string
          is_default: boolean
          name: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          hourly_rate?: number | null
          id?: string
          is_default?: boolean
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          hourly_rate?: number | null
          id?: string
          is_default?: boolean
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      trips: {
        Row: {
          id: string
          trip_date: string
          description: string | null
          project_id: string | null
          trip_from: string | null
          trip_to: string | null
          round_trip: boolean
          km: number
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          trip_date?: string
          description?: string | null
          project_id?: string | null
          trip_from?: string | null
          trip_to?: string | null
          round_trip?: boolean
          km: number
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          trip_date?: string
          description?: string | null
          project_id?: string | null
          trip_from?: string | null
          trip_to?: string | null
          round_trip?: boolean
          km?: number
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "trips_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      time_entries: {
        Row: {
          start_time: string | null
          phase: string | null
          cost_rate: number | null
          billable: boolean
          created_at: string
          created_by: string | null
          description: string | null
          entry_date: string
          id: string
          invoice_id: string | null
          minutes: number
          project_id: string
          rate: number | null
          updated_at: string
        }
        Insert: {
          start_time?: string | null
          phase?: string | null
          cost_rate?: number | null
          billable?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          entry_date?: string
          id?: string
          invoice_id?: string | null
          minutes?: number
          project_id: string
          rate?: number | null
          updated_at?: string
        }
        Update: {
          start_time?: string | null
          phase?: string | null
          cost_rate?: number | null
          billable?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          entry_date?: string
          id?: string
          invoice_id?: string | null
          minutes?: number
          project_id?: string
          rate?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_entries_invoice_fk"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      answer_invoice_email: { Args: { p_message: string; p_invoice: string }; Returns: undefined }
      ensure_internal_project: { Args: never; Returns: string }
      next_invoice_number: { Args: { p_project_id: string }; Returns: string }
      next_job_number: { Args: never; Returns: string }
      record_pay_run: { Args: { p_start: string; p_end: string; p_pay_date: string; p_items: Json }; Returns: string }
      start_gmail_check: { Args: never; Returns: string }
      stop_gmail_check: { Args: never; Returns: undefined }
      undo_pay_run: { Args: { p_run: string }; Returns: undefined }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
