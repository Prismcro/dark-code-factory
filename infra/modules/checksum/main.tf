variable "value" {
  type    = string
  default = ""
}

variable "previous" {
  type    = string
  default = ""
}

output "checksum" {
  value = var.value == "" ? var.previous : sha256(var.value)
}
