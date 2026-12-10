import React from 'react'
import { Table, Checkbox } from 'antd'

import classes from './AccountsTable.module.css'

//columns that can be hidden, grouped by checkbox option value
const toggleOptions = [
  { label: 'Group Name', value: 'groupName', usersOnly: true },
  { label: 'Grant Code', value: 'grantCode', usersOnly: true },
  { label: 'Instruments', value: 'instruments' },
  { label: 'Total Cost', value: 'totalCost' },
  { label: 'Number of Samples', value: 'samplesCount' }
]

//sets hidden on a column and all its nested children
const setHidden = (column, hidden) => {
  const newColumn = { ...column, hidden }
  if (column.children) {
    newColumn.children = column.children.map(child => setHidden(child, hidden))
  }
  return newColumn
}

const AccountsTable = props => {
  const isUsersTable = props.header === 'User Name'
  const options = toggleOptions
    .filter(o => isUsersTable || !o.usersOnly)
    .map(({ label, value }) => ({ label, value }))

  const columns = [
    {
      title: props.header,
      width: 35,
      dataIndex: 'name',
      key: 'name',
      fixed: 'left',
      align: 'center',
      className: classes.NameHighlight
    }
  ]

  //add the grantCode groupName column if data are for user calculation
  if (isUsersTable) {
    columns.push({
      title: 'Group Name',
      width: 35,
      dataIndex: 'groupName',
      key: 'groupName',
      toggle: 'groupName',
      fixed: 'left',
      align: 'center'
    })

    columns.push({
      title: 'Grant Code',
      width: 35,
      dataIndex: 'grantCode',
      key: 'grantCode',
      toggle: 'grantCode',
      fixed: 'left',
      align: 'center'
    })
  }

  //Getting dynamic table headers from the first data object
  props.data[0].costsPerInstrument.forEach((cost, index) => {
    columns.push({
      title: cost.instrument,
      toggle: 'instruments',
      children: [
        {
          title: 'Exp Time',
          children: [
            {
              title: 'Manual',
              dataIndex: 'expTimeClaims' + index,
              align: 'center',
              width: 20
            },
            {
              title: 'Auto',
              dataIndex: 'expTimeAuto' + index,
              align: 'center',
              width: 20
            }
          ]
        },
        {
          title: 'Cost [£]',
          dataIndex: 'cost' + index,
          align: 'center',
          width: 20,
          render: record => <span style={{ color: 'blue' }}>{record}</span>
        }
      ]
    })
  })
  //adding total column header
  columns.push({
    title: 'Total Cost [£]',
    dataIndex: 'totalCost',
    toggle: 'totalCost',
    align: 'center',
    fixed: 'right',
    width: 25,
    className: classes.ColHighlight
  })
  columns.push({
    title: 'Number of Samples',
    dataIndex: 'samplesCount',
    toggle: 'samplesCount',
    align: 'center',
    fixed: 'right',
    width: 25
  })

  const visibleColumns = columns.map(({ toggle, ...col }) =>
    toggle ? setHidden(col, !props.visibleColumns.includes(toggle)) : col
  )

  const data = props.data.map((entry, key) => {
    const newEntry = {
      name: entry.name,
      grantCode: entry.grantCode || undefined,
      groupName: entry.groupName || undefined,
      totalCost: entry.totalCost,
      samplesCount: entry.samplesCount,
      key
    }
    entry.costsPerInstrument.forEach((instr, index) => {
      newEntry['expTimeClaims' + index] = instr.expTimeClaims
      newEntry['expTimeAuto' + index] = instr.expTimeAuto
      newEntry['cost' + index] = instr.cost
    })
    return newEntry
  })

  return (
    <div style={{ margin: '0 50px 0 50px', height: 'fit-content' }}>
      <Checkbox.Group
        value={props.visibleColumns}
        options={options}
        onChange={props.onVisibleColumnsChange}
        style={{ marginBottom: 12 }}
      />
      <Table
        columns={visibleColumns}
        dataSource={data}
        bordered={true}
        size='small'
        pagination={false}
        rowClassName={record => record.name === 'Total' && classes.RowHighlight}
        scroll={{ x: 1500, y: 500 }}
      />
    </div>
  )
}

export default AccountsTable
