run "empty_keeps_fixture" {
  command = plan

  variables {
    value    = ""
    previous = file("testdata/previous-checksum.txt")
  }

  assert {
    condition     = output.checksum == "already-written"
    error_message = "an empty value must keep the fixture checksum"
  }
}

run "new_value_is_sha256" {
  command = plan

  variables {
    value    = "sk-new"
    previous = "already-written"
  }

  assert {
    condition     = output.checksum == sha256("sk-new")
    error_message = "a new value must become its sha256"
  }
}

run "repeat_keeps_sha256" {
  command = plan

  variables {
    value    = "sk-new"
    previous = sha256("sk-new")
  }

  assert {
    condition     = output.checksum == sha256("sk-new")
    error_message = "the same value must keep its checksum"
  }
}
