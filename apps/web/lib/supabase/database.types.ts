
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "announcements": {
                  Row: {
                    "author_id": string | null,"body": string,"category": string,"created_at": string,"deleted_at": string | null,"dorm_id": string,"expires_at": string,"external_id": string | null,"floor": number | null,"id": string,"is_official": boolean,"source": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"body"?: string,"category": string,"created_at"?: string,"deleted_at"?: string | null,"dorm_id": string,"expires_at"?: string,"external_id"?: string | null,"floor"?: number | null,"id"?: string,"is_official"?: boolean,"source"?: string,"title": string
                  }
                  Update: {
                    "author_id"?: string | null,"body"?: string,"category"?: string,"created_at"?: string,"deleted_at"?: string | null,"dorm_id"?: string,"expires_at"?: string,"external_id"?: string | null,"floor"?: number | null,"id"?: string,"is_official"?: boolean,"source"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "announcements_dorm_id_fkey"
      columns: ["dorm_id"]
isOneToOne: false
      referencedRelation: "dorms"
      referencedColumns: ["id"]
    }
                  ]
                },"buildings": {
                  Row: {
                    "address": string,"faculty": string,"id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address": string,"faculty": string,"id": string,"name": string
                  }
                  Update: {
                    "address"?: string,"faculty"?: string,"id"?: string,"name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "buildings_faculty_fkey"
      columns: ["faculty"]
isOneToOne: false
      referencedRelation: "faculties"
      referencedColumns: ["id"]
    }
                  ]
                },"consents": {
                  Row: {
                    "accepted_at": string,"policy_version": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string,"policy_version": string,"user_id"?: string
                  }
                  Update: {
                    "accepted_at"?: string,"policy_version"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"dorm_admin_contacts": {
                  Row: {
                    "dorm_id": string,"email": string,"name": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "dorm_id": string,"email": string,"name"?: string | null
                  }
                  Update: {
                    "dorm_id"?: string,"email"?: string,"name"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "dorm_admin_contacts_dorm_id_fkey"
      columns: ["dorm_id"]
isOneToOne: true
      referencedRelation: "dorms"
      referencedColumns: ["id"]
    }
                  ]
                },"dorm_invites": {
                  Row: {
                    "code": string,"created_at": string,"created_by": string,"dorm_room_id": string,"expires_at": string,"id": string,"max_uses": number,"revoked_at": string | null,"uses": number
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"created_by": string,"dorm_room_id": string,"expires_at"?: string,"id"?: string,"max_uses": number,"revoked_at"?: string | null,"uses"?: number
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"created_by"?: string,"dorm_room_id"?: string,"expires_at"?: string,"id"?: string,"max_uses"?: number,"revoked_at"?: string | null,"uses"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "dorm_invites_dorm_room_id_fkey"
      columns: ["dorm_room_id"]
isOneToOne: false
      referencedRelation: "dorm_rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"dorm_members": {
                  Row: {
                    "dorm_room_id": string,"id": string,"joined_at": string,"left_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "dorm_room_id": string,"id"?: string,"joined_at"?: string,"left_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "dorm_room_id"?: string,"id"?: string,"joined_at"?: string,"left_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "dorm_members_dorm_room_id_fkey"
      columns: ["dorm_room_id"]
isOneToOne: false
      referencedRelation: "dorm_rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"dorm_rooms": {
                  Row: {
                    "capacity": number,"dorm_id": string,"floor": number,"id": string,"number": string
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity": number,"dorm_id": string,"floor": number,"id"?: string,"number": string
                  }
                  Update: {
                    "capacity"?: number,"dorm_id"?: string,"floor"?: number,"id"?: string,"number"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "dorm_rooms_dorm_id_fkey"
      columns: ["dorm_id"]
isOneToOne: false
      referencedRelation: "dorms"
      referencedColumns: ["id"]
    }
                  ]
                },"dorms": {
                  Row: {
                    "campus": string,"created_at": string,"id": string,"name": string,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "campus": string,"created_at"?: string,"id"?: string,"name": string,"slug": string
                  }
                  Update: {
                    "campus"?: string,"created_at"?: string,"id"?: string,"name"?: string,"slug"?: string
                  }
                  Relationships: [
                    
                  ]
                },"expense_splits": {
                  Row: {
                    "expense_id": string,"id": string,"share_cents": number,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "expense_id": string,"id"?: string,"share_cents": number,"user_id"?: string | null
                  }
                  Update: {
                    "expense_id"?: string,"id"?: string,"share_cents"?: number,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "expense_splits_expense_id_fkey"
      columns: ["expense_id"]
isOneToOne: false
      referencedRelation: "expenses"
      referencedColumns: ["id"]
    }
                  ]
                },"expenses": {
                  Row: {
                    "amount_cents": number,"created_at": string,"created_by": string | null,"deleted_at": string | null,"description": string,"dorm_room_id": string,"id": string,"paid_by": string | null,"spent_on": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"description": string,"dorm_room_id": string,"id"?: string,"paid_by"?: string | null,"spent_on": string
                  }
                  Update: {
                    "amount_cents"?: number,"created_at"?: string,"created_by"?: string | null,"deleted_at"?: string | null,"description"?: string,"dorm_room_id"?: string,"id"?: string,"paid_by"?: string | null,"spent_on"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "expenses_dorm_room_id_fkey"
      columns: ["dorm_room_id"]
isOneToOne: false
      referencedRelation: "dorm_rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"faculties": {
                  Row: {
                    "id": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id": string,"name": string
                  }
                  Update: {
                    "id"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"faculty_admin_contacts": {
                  Row: {
                    "email": string,"faculty_id": string,"name": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "email": string,"faculty_id": string,"name"?: string | null
                  }
                  Update: {
                    "email"?: string,"faculty_id"?: string,"name"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "faculty_admin_contacts_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: true
      referencedRelation: "faculties"
      referencedColumns: ["id"]
    }
                  ]
                },"laundry_bookings": {
                  Row: {
                    "cancel_reason": string | null,"cancelled_at": string | null,"created_at": string,"ends_at": string,"id": string,"machine_id": string,"remind": boolean,"reminder_sent_at": string | null,"starts_at": string,"status": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"created_at"?: string,"ends_at": string,"id"?: string,"machine_id": string,"remind"?: boolean,"reminder_sent_at"?: string | null,"starts_at": string,"status"?: string,"user_id": string
                  }
                  Update: {
                    "cancel_reason"?: string | null,"cancelled_at"?: string | null,"created_at"?: string,"ends_at"?: string,"id"?: string,"machine_id"?: string,"remind"?: boolean,"reminder_sent_at"?: string | null,"starts_at"?: string,"status"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "laundry_bookings_machine_id_fkey"
      columns: ["machine_id"]
isOneToOne: false
      referencedRelation: "laundry_machines"
      referencedColumns: ["id"]
    }
                  ]
                },"laundry_machine_issues": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"machine_id": string,"note": string | null,"resolved_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"kind": string,"machine_id": string,"note"?: string | null,"resolved_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"machine_id"?: string,"note"?: string | null,"resolved_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "laundry_machine_issues_machine_id_fkey"
      columns: ["machine_id"]
isOneToOne: false
      referencedRelation: "laundry_machines"
      referencedColumns: ["id"]
    }
                  ]
                },"laundry_machines": {
                  Row: {
                    "dorm_id": string,"id": string,"kind": string,"label": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "dorm_id": string,"id"?: string,"kind": string,"label": string,"status"?: string
                  }
                  Update: {
                    "dorm_id"?: string,"id"?: string,"kind"?: string,"label"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "laundry_machines_dorm_id_fkey"
      columns: ["dorm_id"]
isOneToOne: false
      referencedRelation: "dorms"
      referencedColumns: ["id"]
    }
                  ]
                },"loan_requests": {
                  Row: {
                    "accepted_at": string | null,"created_at": string,"dorm_id": string,"floor": number | null,"id": string,"item": string,"lender_id": string | null,"needed_until": string | null,"note": string | null,"requester_id": string,"returned_at": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"created_at"?: string,"dorm_id": string,"floor"?: number | null,"id"?: string,"item": string,"lender_id"?: string | null,"needed_until"?: string | null,"note"?: string | null,"requester_id": string,"returned_at"?: string | null,"status"?: string
                  }
                  Update: {
                    "accepted_at"?: string | null,"created_at"?: string,"dorm_id"?: string,"floor"?: number | null,"id"?: string,"item"?: string,"lender_id"?: string | null,"needed_until"?: string | null,"note"?: string | null,"requester_id"?: string,"returned_at"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loan_requests_dorm_id_fkey"
      columns: ["dorm_id"]
isOneToOne: false
      referencedRelation: "dorms"
      referencedColumns: ["id"]
    }
                  ]
                },"maintenance_reports": {
                  Row: {
                    "category": string,"created_at": string,"description": string,"dorm_id": string,"dorm_room_id": string | null,"email_error": string | null,"emailed_at": string | null,"id": string,"location": string | null,"photo_path": string | null,"resolved_at": string | null,"status": string,"status_changed_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"created_at"?: string,"description": string,"dorm_id": string,"dorm_room_id"?: string | null,"email_error"?: string | null,"emailed_at"?: string | null,"id"?: string,"location"?: string | null,"photo_path"?: string | null,"resolved_at"?: string | null,"status"?: string,"status_changed_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "category"?: string,"created_at"?: string,"description"?: string,"dorm_id"?: string,"dorm_room_id"?: string | null,"email_error"?: string | null,"emailed_at"?: string | null,"id"?: string,"location"?: string | null,"photo_path"?: string | null,"resolved_at"?: string | null,"status"?: string,"status_changed_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "maintenance_reports_dorm_id_fkey"
      columns: ["dorm_id"]
isOneToOne: false
      referencedRelation: "dorms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "maintenance_reports_dorm_room_id_fkey"
      columns: ["dorm_room_id"]
isOneToOne: false
      referencedRelation: "dorm_rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"display_name": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name": string,"id": string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string,"id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"room_checkins": {
                  Row: {
                    "created_at": string,"ended_at": string | null,"expires_at": string,"id": string,"room_id": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ended_at"?: string | null,"expires_at": string,"id"?: string,"room_id": string,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"ended_at"?: string | null,"expires_at"?: string,"id"?: string,"room_id"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "room_checkins_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "room_checkin_counts"
      referencedColumns: ["room_id"]
    },{
      foreignKeyName: "room_checkins_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"room_reports": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"note": string | null,"resolved_at": string | null,"room_id": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"kind": string,"note"?: string | null,"resolved_at"?: string | null,"room_id": string,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"note"?: string | null,"resolved_at"?: string | null,"room_id"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "room_reports_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "room_checkin_counts"
      referencedColumns: ["room_id"]
    },{
      foreignKeyName: "room_reports_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"room_requests": {
                  Row: {
                    "attendees": number,"created_at": string,"decided_at": string | null,"decided_by": string | null,"decision_note": string | null,"ends_at": string,"faculty_id": string,"id": string,"notified_status": string | null,"reason": string,"requested_by": string,"room_id": string,"starts_at": string,"status": string,"student_seen_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attendees": number,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"ends_at": string,"faculty_id": string,"id"?: string,"notified_status"?: string | null,"reason": string,"requested_by": string,"room_id": string,"starts_at": string,"status"?: string,"student_seen_at"?: string | null
                  }
                  Update: {
                    "attendees"?: number,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decision_note"?: string | null,"ends_at"?: string,"faculty_id"?: string,"id"?: string,"notified_status"?: string | null,"reason"?: string,"requested_by"?: string,"room_id"?: string,"starts_at"?: string,"status"?: string,"student_seen_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "room_requests_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "faculties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "room_requests_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "room_checkin_counts"
      referencedColumns: ["room_id"]
    },{
      foreignKeyName: "room_requests_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"room_schedule": {
                  Row: {
                    "batch_id": number | null,"day": number,"end_time": string,"group_name": string,"id": number,"parity": string,"room_id": string,"start_time": string,"subject": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id"?: number | null,"day": number,"end_time": string,"group_name": string,"id"?: number,"parity"?: string,"room_id": string,"start_time": string,"subject": string
                  }
                  Update: {
                    "batch_id"?: number | null,"day"?: number,"end_time"?: string,"group_name"?: string,"id"?: number,"parity"?: string,"room_id"?: string,"start_time"?: string,"subject"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "room_schedule_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "schedule_import_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "room_schedule_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "room_checkin_counts"
      referencedColumns: ["room_id"]
    },{
      foreignKeyName: "room_schedule_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"rooms": {
                  Row: {
                    "building_id": string,"capacity": number | null,"checked_by": string | null,"checked_on": string | null,"code": string,"floor": number | null,"has_outlets": boolean,"has_projector": boolean,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "building_id": string,"capacity"?: number | null,"checked_by"?: string | null,"checked_on"?: string | null,"code": string,"floor"?: number | null,"has_outlets"?: boolean,"has_projector"?: boolean,"id": string
                  }
                  Update: {
                    "building_id"?: string,"capacity"?: number | null,"checked_by"?: string | null,"checked_on"?: string | null,"code"?: string,"floor"?: number | null,"has_outlets"?: boolean,"has_projector"?: boolean,"id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rooms_building_id_fkey"
      columns: ["building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["id"]
    }
                  ]
                },"schedule_import_batches": {
                  Row: {
                    "created_at": string,"faculty_id": string,"id": number,"reason": string | null,"row_count": number,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"faculty_id": string,"id"?: number,"reason"?: string | null,"row_count": number,"status": string
                  }
                  Update: {
                    "created_at"?: string,"faculty_id"?: string,"id"?: number,"reason"?: string | null,"row_count"?: number,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "schedule_import_batches_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "faculties"
      referencedColumns: ["id"]
    }
                  ]
                },"settlements": {
                  Row: {
                    "amount_cents": number,"created_at": string,"dorm_room_id": string,"from_user": string | null,"id": string,"to_user": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"created_at"?: string,"dorm_room_id": string,"from_user"?: string | null,"id"?: string,"to_user"?: string | null
                  }
                  Update: {
                    "amount_cents"?: number,"created_at"?: string,"dorm_room_id"?: string,"from_user"?: string | null,"id"?: string,"to_user"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "settlements_dorm_room_id_fkey"
      columns: ["dorm_room_id"]
isOneToOne: false
      referencedRelation: "dorm_rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_allowlist": {
                  Row: {
                    "created_at": string,"email": string,"faculty_id": string,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"faculty_id": string,"role"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"faculty_id"?: string,"role"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_allowlist_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "faculties"
      referencedColumns: ["id"]
    }
                  ]
                },"teaching_periods": {
                  Row: {
                    "end_date": string,"id": number,"start_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "end_date": string,"id"?: number,"start_date": string
                  }
                  Update: {
                    "end_date"?: string,"id"?: number,"start_date"?: string
                  }
                  Relationships: [
                    
                  ]
                },"user_roles": {
                  Row: {
                    "dorm_id": string | null,"faculty_id": string | null,"id": string,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "dorm_id"?: string | null,"faculty_id"?: string | null,"id"?: string,"role": string,"user_id": string
                  }
                  Update: {
                    "dorm_id"?: string | null,"faculty_id"?: string | null,"id"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_roles_dorm_id_fkey"
      columns: ["dorm_id"]
isOneToOne: false
      referencedRelation: "dorms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_faculty_id_fkey"
      columns: ["faculty_id"]
isOneToOne: false
      referencedRelation: "faculties"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "room_checkin_counts": {
                  Row: {
                    "active_count": number | null,"room_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"room_recent_reports": {
                  Row: {
                    "kind": string,"report_count": number | null,"room_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "room_reports_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "room_checkin_counts"
      referencedColumns: ["room_id"]
    },{
      foreignKeyName: "room_reports_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "accept_consent":
{ Args: { "p_version": string }; Returns: string
                           },
"activate_schedule_batch":
{ Args: { "p_faculty_id": string,"p_rows": Json }; Returns: number
                           },
"add_expense":
{ Args: { "p_amount_cents": number,"p_description": string,"p_paid_by": string,"p_spent_on": string,"p_split_between": (string)[] }; Returns: string
                           },
"add_laundry_machine":
{ Args: { "p_dorm_id"?: string,"p_kind": string,"p_label": string }; Returns: string
                           },
"admin_room_requests":
{ Args: { "p_from"?: string,"p_status"?: string,"p_to"?: string }; Returns: {
              "attendees": number,"building_id": string,"building_name": string,"capacity": number,"created_at": string,"decided_at": string,"decision_note": string,"effective_status": string,"ends_at": string,"faculty_id": string,"id": string,"overlapping_pending": number,"reason": string,"room_code": string,"room_id": string,"schedule_unknown": boolean,"starts_at": string,"status": string,"student_name": string
            }[]
                           },
"approve_room_request":
{ Args: { "p_id": string,"p_note"?: string }; Returns: number
                           },
"ask_to_borrow":
{ Args: { "p_item": string,"p_needed_until"?: string,"p_note"?: string }; Returns: string
                           },
"attach_report_photo":
{ Args: { "p_path": string,"p_report_id": string }; Returns: undefined
                           },
"book_laundry_slot":
{ Args: { "p_machine_id": string,"p_starts_at": string }; Returns: {
              "cancel_reason": string,"ends_at": string,"id": string,"machine_id": string,"machine_label": string,"starts_at": string,"status": string
            }[]
                           },
"cancel_approved_room_request":
{ Args: { "p_id": string,"p_note": string }; Returns: undefined
                           },
"cancel_laundry_booking":
{ Args: { "p_booking_id": string }; Returns: undefined
                           },
"cancel_loan_request":
{ Args: { "p_request_id": string }; Returns: undefined
                           },
"cancel_my_room_request":
{ Args: { "p_id": string }; Returns: undefined
                           },
"checkin_room":
{ Args: { "p_room_id": string }; Returns: {
              "created_at": string,"expires_at": string,"id": string,"room_id": string
            }[]
                           },
"checkout":
{ Args: { "p_checkin_id": string }; Returns: boolean
                           },
"count_future_bookings":
{ Args: { "p_machine_id": string }; Returns: number
                           },
"create_dorm_invite":
{ Args: { "p_dorm_room_id"?: string }; Returns: {
              "code": string,"expires_at": string,"max_uses": number,"uses": number
            }[]
                           },
"create_maintenance_report":
{ Args: { "p_category": string,"p_description": string,"p_in_my_room"?: boolean,"p_location"?: string }; Returns: {
              "category": string,"created_at": string,"description": string,"id": string,"location": string,"photo_path": string,"room_number": string,"status": string,"status_changed_at": string
            }[]
                           },
"create_room_request":
{ Args: { "p_attendees": number,"p_ends_at": string,"p_reason": string,"p_room_id": string,"p_starts_at": string }; Returns: {
              "attendees": number,"building_name": string,"created_at": string,"decided_at": string,"decision_note": string,"effective_status": string,"ends_at": string,"faculty_id": string,"id": string,"reason": string,"room_code": string,"room_id": string,"starts_at": string,"status": string,"student_seen_at": string
            }[]
                           },
"current_policy_version":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"delete_announcement":
{ Args: { "p_id": string }; Returns: undefined
                           },
"delete_expense":
{ Args: { "p_id": string }; Returns: undefined
                           },
"delete_my_account":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"dorm_announcements":
{ Args: { "p_floor_only"?: boolean }; Returns: {
              "author_name": string,"body": string,"can_delete": boolean,"category": string,"created_at": string,"expires_at": string,"floor": number,"id": string,"is_official": boolean,"title": string
            }[]
                           },
"dorm_loan_board":
{ Args: Record<PropertyKey, never>; Returns: {
              "created_at": string,"expires_at": string,"floor": number,"id": string,"is_mine": boolean,"item": string,"needed_until": string,"note": string,"requester_name": string
            }[]
                           },
"has_current_consent":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"hook_before_user_created":
{ Args: { "event": Json }; Returns: Json
                           },
"is_dorm_admin":
{ Args: { "p_dorm_id": string }; Returns: boolean
                           },
"is_dorm_member":
{ Args: { "p_dorm_id": string }; Returns: boolean
                           },
"is_faculty_admin":
{ Args: { "p_faculty_id": string }; Returns: boolean
                           },
"is_student_email":
{ Args: { "p_email": string }; Returns: boolean
                           },
"laundry_day":
{ Args: { "p_date": string,"p_dorm_id": string }; Returns: {
              "booking_id": string,"ends_at": string,"machine_id": string,"machine_kind": string,"machine_label": string,"machine_status": string,"possibly_broken": boolean,"starts_at": string,"state": string
            }[]
                           },
"leave_dorm_room":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"loan_request_lifetime":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"lock_room_request_for_decision":
{ Args: { "p_id": string }; Returns: {
              "attendees": number,
"created_at": string,
"decided_at": string | null,
"decided_by": string | null,
"decision_note": string | null,
"ends_at": string,
"faculty_id": string,
"id": string,
"notified_status": string | null,
"reason": string,
"requested_by": string,
"room_id": string,
"starts_at": string,
"status": string,
"student_seen_at": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "room_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"mark_my_room_requests_seen":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"mark_returned":
{ Args: { "p_request_id": string }; Returns: undefined
                           },
"my_admin_faculties":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"my_consent_status":
{ Args: Record<PropertyKey, never>; Returns: {
              "accepted_at": string,"current_version": string
            }[]
                           },
"my_dorm_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"my_dorm_room_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"my_loans":
{ Args: Record<PropertyKey, never>; Returns: {
              "accepted_at": string,"created_at": string,"id": string,"item": string,"needed_until": string,"note": string,"other_name": string,"other_room_number": string,"returned_at": string,"role": string,"status": string
            }[]
                           },
"my_report_photo_paths":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"my_room_requests":
{ Args: Record<PropertyKey, never>; Returns: {
              "attendees": number,"building_name": string,"created_at": string,"decided_at": string,"decision_note": string,"effective_status": string,"ends_at": string,"faculty_id": string,"id": string,"reason": string,"room_code": string,"room_id": string,"starts_at": string,"status": string,"student_seen_at": string
            }[]
                           },
"my_roommates":
{ Args: Record<PropertyKey, never>; Returns: {
              "display_name": string
            }[]
                           },
"offer_to_lend":
{ Args: { "p_request_id": string }; Returns: undefined
                           },
"post_announcement":
{ Args: { "p_body": string,"p_category": string,"p_duration_days"?: number,"p_is_official"?: boolean,"p_title": string,"p_whole_dorm": boolean }; Returns: {
              "author_name": string,"body": string,"can_delete": boolean,"category": string,"created_at": string,"expires_at": string,"floor": number,"id": string,"is_official": boolean,"title": string
            }[]
                           },
"record_settlement":
{ Args: { "p_amount_cents": number,"p_to_user": string }; Returns: string
                           },
"redeem_dorm_invite":
{ Args: { "p_code": string }; Returns: string
                           },
"reject_room_request":
{ Args: { "p_id": string,"p_note": string }; Returns: undefined
                           },
"reject_schedule_batch":
{ Args: { "p_faculty_id": string,"p_reason": string,"p_row_count": number }; Returns: number
                           },
"rename_laundry_machine":
{ Args: { "p_label": string,"p_machine_id": string }; Returns: undefined
                           },
"report_machine_issue":
{ Args: { "p_kind": string,"p_machine_id": string,"p_note"?: string }; Returns: string
                           },
"report_room_problem":
{ Args: { "p_kind": string,"p_note"?: string,"p_room_id": string }; Returns: string
                           },
"required_decision_note":
{ Args: { "p_note": string }; Returns: string
                           },
"revoke_dorm_invite":
{ Args: { "p_code": string }; Returns: undefined
                           },
"room_approved_intervals":
{ Args: { "p_at": string,"p_room_id"?: string }; Returns: {
              "day": number,"end_time": string,"room_id": string,"start_time": string
            }[]
                           },
"room_balances":
{ Args: Record<PropertyKey, never>; Returns: {
              "balance_cents": number,"display_name": string,"is_active": boolean,"is_me": boolean,"user_id": string
            }[]
                           },
"room_day_entries":
{ Args: { "p_at": string,"p_room_id"?: string }; Returns: {
              "day": number,"end_time": string,"group_name": string,"parity": string,"room_id": string,"start_time": string,"subject": string
            }[]
                           },
"room_has_scheduled_class":
{ Args: { "p_ends_at": string,"p_room_id": string,"p_starts_at": string }; Returns: boolean
                           },
"room_status":
{ Args: { "p_at": string,"p_room_id": string }; Returns: {
              "status": string,"until": string
            }[]
                           },
"rooms_with_status":
{ Args: { "p_at": string,"p_room_id"?: string }; Returns: {
              "building_id": string,"building_name": string,"capacity": number,"code": string,"floor": number,"has_outlets": boolean,"has_projector": boolean,"id": string,"status": string,"until": string
            }[]
                           },
"schedule_import_state":
{ Args: { "p_faculty_id": string }; Returns: Json
                           },
"set_laundry_reminder":
{ Args: { "p_booking_id": string,"p_remind": boolean }; Returns: undefined
                           },
"set_machine_status":
{ Args: { "p_machine_id": string,"p_status": string }; Returns: number
                           },
"set_report_status":
{ Args: { "p_report_id": string,"p_status": string }; Returns: undefined
                           },
"teaching_week":
{ Args: { "p_at": string }; Returns: number
                           },
"upsert_room_catalog":
{ Args: { "p_buildings": Json,"p_faculties": Json,"p_rooms": Json }; Returns: {
              "code": string,"kind": string
            }[]
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
