# ───────────────────────────── Monitoring and alerts ─────────────────────────────
#
# Checks run from Google's uptime probers, outside our services, so they still fire when Cloud Run or the
# database is down. Alerts go to var.alert_channel_ids (notification channels made in the console, e.g. the
# waba.cloud alerts channel); with none set, incidents still open in Cloud Monitoring but nobody is told.

locals {
  uptime_checks = {
    site = { host = var.site_domain, path = "/", json_state = false, name = "Website" }
    api  = { host = var.api_domain, path = "/healthz", json_state = false, name = "API" }
    # The events role probes the API, console and webhook delivery every minute and publishes the result. "down"
    # means a probe failed or deliveries are 15+ minutes late; "unknown" means the events role stopped probing.
    status = { host = var.site_domain, path = "/status.json", json_state = true, name = "Status (webhooks, delivery, probes)" }
  }
}

resource "google_monitoring_uptime_check_config" "check" {
  for_each     = local.uptime_checks
  display_name = "waba.cloud ${each.value.name}"
  timeout      = "10s"
  period       = "60s"

  http_check {
    path         = each.value.path
    port         = 443
    use_ssl      = true
    validate_ssl = true
    accepted_response_status_codes { status_class = "STATUS_CLASS_2XX" }
  }

  dynamic "content_matchers" {
    for_each = each.value.json_state ? [1] : []
    content {
      content = "operational|maintenance|degraded"
      matcher = "MATCHES_JSON_PATH"
      json_path_matcher {
        json_path    = "$.state"
        json_matcher = "REGEX_MATCH"
      }
    }
  }

  monitored_resource {
    type   = "uptime_url"
    labels = { project_id = var.project_id, host = each.value.host }
  }

  checker_type = "STATIC_IP_CHECKERS"
}

resource "google_monitoring_alert_policy" "uptime" {
  for_each     = local.uptime_checks
  display_name = "waba.cloud ${each.value.name} is failing"
  combiner     = "OR"
  severity     = "CRITICAL"

  conditions {
    display_name = "Uptime check failing from 2+ regions"
    condition_threshold {
      filter          = "metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND resource.type=\"uptime_url\" AND metric.label.check_id=\"${google_monitoring_uptime_check_config.check[each.key].uptime_check_id}\""
      comparison      = "COMPARISON_GT"
      threshold_value = 1
      duration        = "120s"
      aggregations {
        alignment_period     = "1200s"
        per_series_aligner   = "ALIGN_NEXT_OLDER"
        cross_series_reducer = "REDUCE_COUNT_FALSE"
        group_by_fields      = ["resource.label.*"]
      }
      trigger { count = 1 }
    }
  }

  documentation {
    content   = "https://${each.value.host}${each.value.path} has failed from at least two checker regions for 2 minutes. Public status: https://${var.site_domain}/status. Logs: https://console.cloud.google.com/run?project=${var.project_id}"
    mime_type = "text/markdown"
  }
  notification_channels = var.alert_channel_ids
}

resource "google_monitoring_alert_policy" "server_errors" {
  display_name = "waba.cloud 5xx responses"
  combiner     = "OR"
  severity     = "ERROR"

  conditions {
    display_name = "More than 10 5xx responses in 5 minutes"
    condition_threshold {
      filter          = "metric.type=\"run.googleapis.com/request_count\" AND resource.type=\"cloud_run_revision\" AND metric.label.response_code_class=\"5xx\""
      comparison      = "COMPARISON_GT"
      threshold_value = 10
      duration        = "0s"
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_DELTA"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.service_name"]
      }
      trigger { count = 1 }
    }
  }

  documentation {
    content   = "A Cloud Run service returned more than 10 server errors in 5 minutes. Check its logs in https://console.cloud.google.com/run?project=${var.project_id}"
    mime_type = "text/markdown"
  }
  notification_channels = var.alert_channel_ids
}

resource "google_monitoring_alert_policy" "error_logs" {
  display_name = "waba.cloud error logged"
  combiner     = "OR"
  severity     = "WARNING"

  conditions {
    display_name = "ERROR or worse in a waba.cloud service"
    condition_matched_log {
      filter = "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=(\"waba-api\" OR \"waba-events\" OR \"waba-web\") AND severity>=ERROR"
    }
  }

  # One notification per 30 minutes at most; the incident links to the matching logs.
  alert_strategy {
    notification_rate_limit { period = "1800s" }
    auto_close = "3600s"
  }

  documentation {
    content   = "A waba.cloud service logged an error. The incident links to the log entry."
    mime_type = "text/markdown"
  }
  notification_channels = var.alert_channel_ids
}

resource "google_monitoring_alert_policy" "database" {
  display_name = "waba.cloud database under pressure"
  combiner     = "OR"
  severity     = "WARNING"

  conditions {
    display_name = "CPU above 80% for 15 minutes"
    condition_threshold {
      filter          = "metric.type=\"cloudsql.googleapis.com/database/cpu/utilization\" AND resource.type=\"cloudsql_database\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0.8
      duration        = "900s"
      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_MEAN"
      }
      trigger { count = 1 }
    }
  }

  conditions {
    display_name = "Disk above 80% full"
    condition_threshold {
      filter          = "metric.type=\"cloudsql.googleapis.com/database/disk/utilization\" AND resource.type=\"cloudsql_database\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0.8
      duration        = "600s"
      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_MEAN"
      }
      trigger { count = 1 }
    }
  }

  conditions {
    display_name = "Memory above 90% for 15 minutes"
    condition_threshold {
      filter          = "metric.type=\"cloudsql.googleapis.com/database/memory/utilization\" AND resource.type=\"cloudsql_database\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0.9
      duration        = "900s"
      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_MEAN"
      }
      trigger { count = 1 }
    }
  }

  documentation {
    content   = "Cloud SQL waba-pg is running hot. Consider a larger var.db_tier. https://console.cloud.google.com/sql/instances/waba-pg/overview?project=${var.project_id}"
    mime_type = "text/markdown"
  }
  notification_channels = var.alert_channel_ids
}
