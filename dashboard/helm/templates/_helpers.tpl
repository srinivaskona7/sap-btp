{{/*
Expand the name of the chart.
*/}}
{{- define "kyma-dashboard.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "kyma-dashboard.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- printf "%s" $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}

{{- define "kyma-dashboard.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "kyma-dashboard.labels" -}}
helm.sh/chart: {{ include "kyma-dashboard.chart" . }}
app.kubernetes.io/name: {{ include "kyma-dashboard.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{- define "kyma-dashboard.selectorLabels" -}}
app.kubernetes.io/name: {{ include "kyma-dashboard.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/* Kubeconfig secret name */}}
{{- define "kyma-dashboard.kubeconfigSecretName" -}}
{{- if .Values.kubeconfig.secretName }}
{{- .Values.kubeconfig.secretName }}
{{- else }}
{{- printf "%s-kubeconfig" (include "kyma-dashboard.fullname" .) }}
{{- end }}
{{- end }}
