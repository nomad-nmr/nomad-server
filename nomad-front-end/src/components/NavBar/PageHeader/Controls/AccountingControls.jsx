import React, { Fragment, useState } from 'react'
import { Button, Space, Divider, Input, Switch } from 'antd'
import { CSVLink } from 'react-csv'
import dayjs from 'dayjs'
import { CloudDownloadOutlined } from '@ant-design/icons'

import classes from '../PageHeader.module.css'

const AccountingControls = props => {
  const { Search } = Input
  const {
    setGrantsVisible,
    tableData,
    tableHeader,
    accType,
    groupName,
    searchHandler,
    searchDefValue,
    showZeroValues,
    visibleColumns,
    onShowZeroValuesChange,
    showArchived,
    onShowArchivedChange,
    setGrantsShowArchived,
    onSetGrantsShowArchivedChange
  } = props
  const standardColumns = {
    grants: ['Grant Code', 'Description', 'Users', 'Manual Cost', 'Auto Cost', 'Total Cost [£]']
  }
  const isVisible = key => !visibleColumns || visibleColumns.includes(key)

  const columnsParser = (head, data, type) => {
    let columns = []

    if (type === 'Grants') {
      columns = standardColumns.grants
    } else {
      //order and visibility mirror AccountsTable columns
      columns = [head]
      if (type === 'Users') {
        if (isVisible('groupName')) columns.push('Group Name')
        if (isVisible('grantCode')) columns.push('Grant Code')
      }
      if (isVisible('instruments')) {
        data[0].costsPerInstrument.forEach(({ instrument }) => {
          columns.push(
            instrument + ' Exp Time Manual',
            instrument + ' Exp Time Auto',
            instrument + ' Cost [£]'
          )
        })
      }
      if (isVisible('totalCost')) columns.push('Total Cost [£]')
      if (isVisible('samplesCount')) columns.push('Number of Samples')
    }

    return columns
  }

  const rowsParser = (data, type) => {
    //column names are done, now do the data
    let rows = []

    if (type === 'Grants') {
      data.forEach(row => {
        let flatrow = []
        //destructure important stuff
        const { costExps, costClaims, grantCode, description, totalCost, usersArray } = row

        //flatten the users array as text
        let users = usersArray.map(userOBJ => `${userOBJ.username} (${userOBJ.fullName})`)

        //finalize
        flatrow = [grantCode, description, users.join(', '), costClaims, costExps, totalCost]

        //add to the rows
        rows = [...rows, flatrow]
      })
    } else {
      data.forEach(row => {
        const FlatRow = [row.name]

        if (type === 'Users') {
          if (isVisible('groupName')) FlatRow.push(row.groupName)
          if (isVisible('grantCode')) FlatRow.push(row.grantCode)
        }
        if (isVisible('instruments')) {
          row.costsPerInstrument.forEach(({ cost, expTimeAuto, expTimeClaims }) => {
            FlatRow.push(expTimeClaims, expTimeAuto, cost)
          })
        }
        if (isVisible('totalCost')) FlatRow.push(row.totalCost)
        if (isVisible('samplesCount')) FlatRow.push(row.samplesCount)
        rows.push(FlatRow)
      })
    }
    return rows
  }

  const dataParser = (head, data, type) => {
    let rows = data[1] ? [columnsParser(head, data, type), ...rowsParser(data, type)] : []
    return rows
  }

  const filteredTableData =
    showZeroValues || tableData.length === 0
      ? tableData
      : tableData.filter(row => row.totalCost !== 0)

  let controlElements = (
    <Fragment>
      <Button
        className={{ ...classes.Button }}
        style={{ marginLeft: '10px' }}
        type='primary'
        onClick={() => props.toggleCostDrawer()}
      >
        Set Costing
      </Button>
      <Button
        type={'primary'}
        onClick={() => props.toggleSetGrants()}
        style={{ marginLeft: '10px' }}
      >
        Set Grants
      </Button>

      <div style={{ display: 'inline-flex', alignItems: 'center', marginLeft: '10px' }}>
        <span style={{ marginRight: '8px' }}>Show Zero Values</span>
        <Switch checked={showZeroValues} onChange={onShowZeroValuesChange} />
      </div>

      {accType === 'Grants' && (
        <div style={{ display: 'inline-flex', alignItems: 'center', marginLeft: '10px' }}>
          <span style={{ marginRight: '8px' }}>Show Archived</span>
          <Switch checked={showArchived} onChange={onShowArchivedChange} />
        </div>
      )}

      <Divider vertical />

      <CSVLink
        aria-disabled={!filteredTableData[1]}
        data={dataParser(tableHeader, filteredTableData, accType)}
        filename={`${accType} Accounting ${
          accType === 'Users' && groupName ? '[' + groupName + '] ' : ''
        }${dayjs().format('DD-MM-YY HH_mm')} .csv`}
      >
        <Button disabled={!filteredTableData[1]} icon={<CloudDownloadOutlined />}>
          Download CSV
        </Button>
      </CSVLink>
    </Fragment>
  )

  if (setGrantsVisible) {
    controlElements = (
      <Fragment>
        <Button
          type='primary'
          onClick={() => props.toggleAddGrant()}
          style={{ marginLeft: '10px' }}
        >
          Add Grant
        </Button>
        <Search
          placeholder='description'
          allowClear
          onSearch={searchHandler}
          style={{ width: 150, marginLeft: '10px' }}
          defaultValue={searchDefValue}
        />
        <div style={{ display: 'inline-flex', alignItems: 'center', marginLeft: '10px' }}>
          <span style={{ marginRight: '8px' }}>Show Archived</span>
          <Switch checked={setGrantsShowArchived} onChange={onSetGrantsShowArchivedChange} />
        </div>
        <Divider vertical />
        <Button
          className={{ ...classes.Button, marginLeft: '10px' }}
          onClick={() => props.toggleSetGrants()}
        >
          Close & Return
        </Button>
      </Fragment>
    )
  }

  return (
    <Space className={{ ...classes.ExtraContainer }} style={{ flexWrap: 'wrap' }}>
      {controlElements}
    </Space>
  )
}

export default AccountingControls
